import { EmbedBuilder, PermissionFlagsBits, RESTJSONErrorCodes } from 'discord.js';
import { config } from './config.js';
import { db } from './db.js';
import { graceTimers } from './enforce.js';
import { silenceDeadlines } from './idle.js';

const TICK_MS = 5_000;
// Slightly under TICK_MS so interval jitter never skips a tick.
const MIN_EDIT_GAP_MS = 4_000;
const MAX_ROWS = 20;

const KINDS = {
  deaf: { emoji: '🎧', label: 'deafened' },
  mute: { emoji: '🔇', label: 'muted' },
  silence: { emoji: '🤫', label: 'silent' },
};

export const BOARD_PERMISSIONS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
];

const q = {
  all: db.prepare('SELECT guild_id, channel_id, message_id FROM live_boards'),
  get: db.prepare('SELECT channel_id, message_id FROM live_boards WHERE guild_id = ?'),
  upsert: db.prepare(
    `INSERT INTO live_boards (guild_id, channel_id, message_id) VALUES (?, ?, ?)
     ON CONFLICT (guild_id) DO UPDATE SET channel_id = excluded.channel_id, message_id = excluded.message_id`,
  ),
  remove: db.prepare('DELETE FROM live_boards WHERE guild_id = ?'),
};

const lastRender = new Map();
const inFlight = new Set();

const remaining = (deadline, now) => Math.max(0, Math.ceil((deadline - now) / 1000));
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function timers(guild, now) {
  const soonest = new Map();
  const offer = (userId, deadline) => {
    const current = soonest.get(userId);
    if (!current || deadline < current.deadline) soonest.set(userId, { userId, deadline });
  };

  for (const [key, grace] of graceTimers) {
    const [guildId, userId] = key.split(':');
    if (guildId !== guild.id) continue;
    offer(userId, grace.deadline);
  }

  const silence = config.watch.has('idle') ? silenceDeadlines(guild) : { channelId: null, deadlines: [] };
  for (const { userId, deadline } of silence.deadlines) offer(userId, deadline);

  // The label follows what the member is doing, even when the silence clock happens to run out first.
  const rows = [...soonest.values()]
    .map((r) => {
      const vs = guild.voiceStates.cache.get(r.userId);
      return { ...r, kind: vs?.selfDeaf ? 'deaf' : vs?.selfMute ? 'mute' : 'silence' };
    })
    .sort((a, b) => a.deadline - b.deadline);
  const signature = JSON.stringify([silence.channelId, rows.map((r) => [r.userId, r.kind, remaining(r.deadline, now)])]);
  return { rows, silenceChannelId: silence.channelId, signature };
}

function render({ rows, silenceChannelId }, now) {
  const lines = rows.slice(0, MAX_ROWS).map(({ userId, kind, deadline }) => {
    const { emoji, label } = KINDS[kind];
    const left = remaining(deadline, now);
    const when = left <= 0 ? 'on the way out 🚜' : `out in **${clock(left)}**`;
    return `${emoji} <@${userId}> ${label} — ${when}`;
  });
  if (rows.length > MAX_ROWS) lines.push(`… and ${rows.length - MAX_ROWS} more`);

  const notes = [];
  if (config.watch.has('idle')) {
    notes.push(silenceChannelId ? `Silence is measured in <#${silenceChannelId}>.` : 'No voice channel to measure silence in right now.');
  }

  return new EmbedBuilder()
    .setColor(0xf59f00)
    .setTitle('⏱️ Live – who is on the way out?')
    .setDescription([lines.join('\n') || 'Nobody is on the way out right now 😇', ...notes].join('\n\n'))
    .setFooter({ text: 'Updated' })
    .setTimestamp(now);
}

const GONE = new Set([
  RESTJSONErrorCodes.UnknownMessage,
  RESTJSONErrorCodes.UnknownChannel,
  RESTJSONErrorCodes.MissingAccess,
  RESTJSONErrorCodes.MissingPermissions,
]);
const isGone = (err) => GONE.has(err?.code);

async function refresh(client, { guild_id: guildId, channel_id: channelId, message_id: messageId }, now) {
  const guild = client.guilds.cache.get(guildId);
  if (!guild || inFlight.has(guildId)) return;
  const state = timers(guild, now);
  const last = lastRender.get(guildId);
  if (last && (last.signature === state.signature || now - last.at < MIN_EDIT_GAP_MS)) return;
  lastRender.set(guildId, { signature: state.signature, at: now });

  inFlight.add(guildId);
  try {
    const channel = guild.channels.cache.get(channelId) ?? (await guild.channels.fetch(channelId));
    await channel.messages.edit(messageId, { embeds: [render(state, now)], allowedMentions: { parse: [] } });
  } catch (err) {
    if (isGone(err)) {
      q.remove.run(guildId);
      lastRender.delete(guildId);
      console.warn(`[live] board in ${guildId} is gone, stopped updating it`);
    } else {
      console.error(`[live] could not update board in ${guildId}:`, err.message);
    }
  } finally {
    inFlight.delete(guildId);
  }
}

export async function startBoard(channel) {
  const { guild } = channel;
  const now = Date.now();
  const state = timers(guild, now);
  const message = await channel.send({ embeds: [render(state, now)], allowedMentions: { parse: [] } });

  const previous = q.get.get(guild.id);
  q.upsert.run(guild.id, channel.id, message.id);
  lastRender.set(guild.id, { signature: state.signature, at: now });

  if (previous) {
    const old = guild.channels.cache.get(previous.channel_id);
    await old?.messages.delete(previous.message_id).catch(() => {});
  }
}

export function startLiveBoards(client) {
  setInterval(() => {
    const now = Date.now();
    for (const board of q.all.all()) {
      if (config.guildIds.size > 0 && !config.guildIds.has(board.guild_id)) continue;
      refresh(client, board, now).catch((err) => console.error('[live] refresh failed:', err));
    }
  }, TICK_MS);
}
