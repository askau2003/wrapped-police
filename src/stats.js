import { db } from './db.js';

export function getStats(guildId, userIds = null, now = Date.now()) {
  const filtered = Array.isArray(userIds);
  const where = (extra = '') =>
    `guild_id = @guild${filtered ? ' AND user_id IN (SELECT value FROM json_each(@users))' : ''}${extra}`;
  const params = { guild: guildId, now };
  if (filtered) params.users = JSON.stringify(userIds);

  const dur = '(COALESCE(ended_at, @now) - started_at)';
  const one = (sql) => db.prepare(sql).get(params);

  const interval = (kind) => {
    const k = `kind = '${kind}'`;
    return {
      total: one(`SELECT COALESCE(SUM(${dur}), 0) AS v FROM state_intervals WHERE ${where(` AND ${k}`)}`).v,
      longest: one(
        `SELECT user_id AS userId, ${dur} AS ms FROM state_intervals WHERE ${where(` AND ${k}`)} ORDER BY ms DESC LIMIT 1`,
      ) ?? null,
      // Only finished intervals: a still-running mute has no final length yet.
      shortest: one(
        `SELECT user_id AS userId, ${dur} AS ms FROM state_intervals WHERE ${where(` AND ${k} AND ended_at IS NOT NULL`)} ORDER BY ms ASC LIMIT 1`,
      ) ?? null,
    };
  };

  const enforcements = { mute: 0, deaf: 0, idle: 0 };
  for (const row of db
    .prepare(`SELECT reason, COUNT(*) AS n FROM enforcements WHERE ${where()} GROUP BY reason`)
    .all(params)) {
    enforcements[row.reason] = row.n;
  }

  const silence = one(
    `SELECT COALESCE(SUM(ended_at - started_at), 0) AS total, COUNT(*) AS spans FROM silence_spans WHERE ${where()}`,
  );

  return {
    vcTotal: one(`SELECT COALESCE(SUM(${dur}), 0) AS v FROM voice_sessions WHERE ${where()}`).v,
    mute: interval('mute'),
    deaf: interval('deaf'),
    silence: { total: silence.total, spans: silence.spans },
    enforcements,
    trackingSince: db.prepare('SELECT MIN(started_at) AS v FROM voice_sessions WHERE guild_id = ?').get(guildId).v,
  };
}
