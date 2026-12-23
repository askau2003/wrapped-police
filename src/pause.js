import { config } from './config.js';
import { db } from './db.js';

const TICK_MS = 5_000;

const q = {
  open: db.prepare('SELECT id, guild_id, user_id, until FROM pauses WHERE ended_at IS NULL'),
  insert: db.prepare('INSERT INTO pauses (guild_id, user_id, started_at, until) VALUES (?, ?, ?, ?)'),
  close: db.prepare('UPDATE pauses SET ended_at = ? WHERE id = ?'),
  used: db.prepare(
    `SELECT COALESCE(SUM(MIN(COALESCE(ended_at, until), @now) - MAX(started_at, @since)), 0) AS ms FROM pauses
     WHERE guild_id = @guild AND user_id = @user AND COALESCE(ended_at, until) > @since AND started_at < @now`,
  ),
};

const active = new Map();
let onChange = () => {};
const notify = (guildId, userId) => {
  try {
    onChange(guildId, userId);
  } catch (err) {
    console.error('[pause] change handling failed:', err);
  }
};
const key = (guildId, userId) => `${guildId}:${userId}`;

export const isPaused = (guildId, userId) => active.has(key(guildId, userId));

export const pausedUntil = (guildId, userId) => active.get(key(guildId, userId))?.until ?? null;

export const midnightAfter = (now) => {
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
};

const midnightBefore = (now) => new Date(now).setHours(0, 0, 0, 0);

export const remainingToday = (guildId, userId, now = Date.now()) =>
  Math.max(0, config.pauseMs - q.used.get({ guild: guildId, user: userId, since: midnightBefore(now), now }).ms);

export function startPause(member, now = Date.now()) {
  const { guild, id: userId } = member;
  if (!member.voice?.channelId) return { error: 'not-in-voice' };
  if (isPaused(guild.id, userId)) return { error: 'already-paused' };
  const left = remainingToday(guild.id, userId, now);
  if (left < 1000) return { error: 'quota-used' };
  const until = now + left;
  const { lastInsertRowid } = q.insert.run(guild.id, userId, now, until);
  active.set(key(guild.id, userId), { id: lastInsertRowid, until });
  notify(guild.id, userId);
  return { until };
}

export function endPause(guildId, userId, now = Date.now()) {
  const k = key(guildId, userId);
  const pause = active.get(k);
  if (!pause) return false;
  active.delete(k);
  q.close.run(Math.min(now, pause.until), pause.id);
  notify(guildId, userId);
  return true;
}

export function startPauses(client, handler) {
  onChange = handler;
  const now = Date.now();
  for (const row of q.open.all()) {
    const inVoice = !!client.guilds.cache.get(row.guild_id)?.voiceStates.cache.get(row.user_id)?.channelId;
    if (row.until <= now || !inVoice) q.close.run(Math.min(row.until, now), row.id);
    else active.set(key(row.guild_id, row.user_id), { id: row.id, until: row.until });
  }

  setInterval(() => {
    const now = Date.now();
    for (const [k, pause] of active) {
      if (pause.until > now) continue;
      const [guildId, userId] = k.split(':');
      endPause(guildId, userId, now);
    }
  }, TICK_MS);
}
