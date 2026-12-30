import { ChannelType } from 'discord.js';
import { getVoiceConnection, joinVoiceChannel, VoiceConnectionStatus } from '@discordjs/voice';
import { config, isExempt } from './config.js';
import { enforce } from './enforce.js';
import { isPaused } from './pause.js';
import { onSpeech } from './speech.js';
import { logEvent } from './webhook.js';

const TICK_MS = 5_000;
const PICK_EVERY_MS = 30_000;
const lastSpoke = new Map();
const lastPick = new Map();
const wired = new WeakSet();
const key = (guildId, userId) => `${guildId}:${userId}`;

const watchedMembers = (channel) =>
  channel.members.filter(
    (member) => !member.user.bot && !isExempt(member, channel.id) && !isPaused(channel.guild.id, member.id),
  );

export function pickChannel(guild, currentId) {
  let best = null;
  let bestCount = 0;
  for (const channel of guild.channels.cache.values()) {
    if (channel.type !== ChannelType.GuildVoice && channel.type !== ChannelType.GuildStageVoice) continue;
    if (channel.id === guild.afkChannelId || config.exemptChannelIds.has(channel.id)) continue;
    if (!channel.joinable) continue;
    const count = watchedMembers(channel).size;
    // Moving restarts everyone's silence clock, so a tie keeps the bot where it is.
    if (count > bestCount || (count > 0 && count === bestCount && channel.id === currentId)) {
      best = channel;
      bestCount = count;
    }
  }
  return best;
}

function listen(channel) {
  const { guild } = channel;
  const connection = joinVoiceChannel({
    channelId: channel.id,
    guildId: guild.id,
    adapterCreator: guild.voiceAdapterCreator,
    selfDeaf: false,
    selfMute: true,
  });

  // Members are only judged on time the bot could actually hear them.
  const now = Date.now();
  for (const member of channel.members.values()) lastSpoke.set(key(guild.id, member.id), now);

  if (!wired.has(connection)) {
    wired.add(connection);
    onSpeech(connection.receiver.speaking, (userId) => lastSpoke.set(key(guild.id, userId), Date.now()));
    connection.on(VoiceConnectionStatus.Disconnected, () => connection.destroy());
    connection.on('error', (error) => logEvent({ level: 'error', title: 'Voice connection error', channel, details: error.message }));
  }
}

const watchedChannel = (guild) => {
  const id = getVoiceConnection(guild.id)?.joinConfig.channelId;
  return id ? guild.channels.cache.get(id) ?? null : null;
};

export function silenceDeadlines(guild) {
  const channel = watchedChannel(guild);
  if (!channel) return { channelId: null, deadlines: [] };
  const now = Date.now();
  const deadlines = watchedMembers(channel).map((member) => ({
    userId: member.id,
    deadline: (lastSpoke.get(key(guild.id, member.id)) ?? now) + config.idleMs,
  }));
  return { channelId: channel.id, deadlines };
}

async function checkGuild(guild) {
  const now = Date.now();
  const connection = getVoiceConnection(guild.id);
  const currentId = connection?.joinConfig.channelId;

  // Kicks are checked every tick so they land on time, but hopping channels that often would be noisy.
  if (!currentId || now - (lastPick.get(guild.id) ?? 0) >= PICK_EVERY_MS) {
    lastPick.set(guild.id, now);
    const target = pickChannel(guild, currentId);
    if (!target) {
      connection?.destroy();
      return;
    }
    if (target.id !== currentId) {
      listen(target);
      return;
    }
  }

  const channel = watchedChannel(guild);
  if (!channel) return;
  for (const member of watchedMembers(channel).values()) {
    const k = key(guild.id, member.id);
    if (!lastSpoke.has(k)) lastSpoke.set(k, now);
    if (now - lastSpoke.get(k) < config.idleMs) continue;
    lastSpoke.delete(k);
    await enforce(member.voice, `silent for ${Math.round(config.idleMs / 60_000)} min`);
  }
}

// A stale timestamp from before a pause would get the member disconnected the moment it ends.
export const resetSilenceClock = (guildId, userId) => lastSpoke.delete(key(guildId, userId));

export function onVoiceStateUpdate(oldState, newState) {
  if (oldState.channelId === newState.channelId) return;
  const k = key(newState.guild.id, newState.id);
  const watchedId = getVoiceConnection(newState.guild.id)?.joinConfig.channelId;
  if (newState.channelId && newState.channelId === watchedId) lastSpoke.set(k, Date.now());
  else lastSpoke.delete(k);
}

export function startIdleWatch(client) {
  setInterval(() => {
    for (const guild of client.guilds.cache.values()) {
      if (config.guildIds.size > 0 && !config.guildIds.has(guild.id)) continue;
      checkGuild(guild).catch((error) => console.error(`Idle check failed in ${guild.id}: ${error.message}`));
    }
  }, TICK_MS);
}
