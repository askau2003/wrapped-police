import { db } from './db.js';

const clipped = '(MIN(COALESCE(ended_at, @now), @now) - MAX(started_at, @since))';
const overlaps = 'guild_id = @guild AND COALESCE(ended_at, @now) > @since AND started_at < @now';

const q = {
  vc: db.prepare(`SELECT user_id, SUM(${clipped}) AS ms FROM voice_sessions WHERE ${overlaps} GROUP BY user_id`),
  intervals: db.prepare(
    `SELECT user_id, kind, SUM(${clipped}) AS ms FROM state_intervals WHERE ${overlaps} GROUP BY user_id, kind`,
  ),
  silence: db.prepare(`SELECT user_id, SUM(${clipped}) AS ms FROM silence_spans WHERE ${overlaps} GROUP BY user_id`),
  busts: db.prepare(
    `SELECT user_id, reason, COUNT(*) AS n, MAX(at) AS last FROM enforcements
     WHERE guild_id = @guild AND at >= @since AND at <= @now GROUP BY user_id, reason`,
  ),
  paused: db.prepare(
    `SELECT user_id, SUM(MIN(COALESCE(ended_at, until), @now) - MAX(started_at, @since)) AS ms FROM pauses
     WHERE guild_id = @guild AND COALESCE(ended_at, until) > @since AND started_at < @now GROUP BY user_id`,
  ),
  since: db.prepare('SELECT MIN(started_at) AS v FROM voice_sessions WHERE guild_id = ?'),
};

export const blank = () => ({
  vc: 0,
  mute: 0,
  deaf: 0,
  silence: 0,
  farmed: 0,
  paused: 0,
  real: 0,
  busts: { mute: 0, deaf: 0, idle: 0 },
  bustTotal: 0,
  lastBust: null,
});

export function getUserStats(guildId, { since = 0, now = Date.now() } = {}) {
  const params = { guild: guildId, since, now };
  const users = new Map();
  const get = (id) => {
    if (!users.has(id)) users.set(id, blank());
    return users.get(id);
  };

  for (const r of q.vc.all(params)) get(r.user_id).vc = r.ms;
  for (const r of q.intervals.all(params)) get(r.user_id)[r.kind] = r.ms;
  for (const r of q.silence.all(params)) get(r.user_id).silence = r.ms;
  const paused = new Map(q.paused.all(params).map((r) => [r.user_id, r.ms]));
  for (const r of q.busts.all(params)) {
    const u = get(r.user_id);
    u.busts[r.reason] = r.n;
    if (!u.lastBust || r.last > u.lastBust.at) u.lastBust = { at: r.last, reason: r.reason };
  }

  for (const [id, u] of users) {
    // Intervals clipped at the period edges can add up to slightly more than the voice time.
    u.farmed = Math.min(u.vc, u.mute + u.deaf + u.silence);
    u.paused = Math.min(u.vc - u.farmed, paused.get(id) ?? 0);
    u.real = u.vc - u.farmed - u.paused;
    u.bustTotal = u.busts.mute + u.busts.deaf + u.busts.idle;
  }
  return users;
}

export const trackingSince = (guildId) => q.since.get(guildId).v;
