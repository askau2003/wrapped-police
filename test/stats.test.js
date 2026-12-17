import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { db } from '../src/db.js';
import { getUserStats } from '../src/stats.js';

const MIN = 60_000;
const G = 'guild';

beforeEach(() => {
  for (const t of ['voice_sessions', 'state_intervals', 'silence_spans', 'enforcements', 'pauses']) {
    db.exec(`DELETE FROM ${t}`);
  }
});

const session = (user, start, end) =>
  db
    .prepare('INSERT INTO voice_sessions (guild_id, user_id, started_at, ended_at, last_seen) VALUES (?, ?, ?, ?, ?)')
    .run(G, user, start, end, end ?? start);
const interval = (user, kind, start, end) =>
  db
    .prepare(
      'INSERT INTO state_intervals (guild_id, user_id, kind, started_at, ended_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(G, user, kind, start, end, end ?? start);
const silence = (user, start, end) =>
  db.prepare('INSERT INTO silence_spans (guild_id, user_id, started_at, ended_at) VALUES (?, ?, ?, ?)').run(G, user, start, end);
const bust = (user, reason, at) =>
  db.prepare('INSERT INTO enforcements (guild_id, user_id, reason, at) VALUES (?, ?, ?, ?)').run(G, user, reason, at);
const pause = (user, start, until, end = null) =>
  db
    .prepare('INSERT INTO pauses (guild_id, user_id, started_at, until, ended_at) VALUES (?, ?, ?, ?, ?)')
    .run(G, user, start, until, end);

test('splits voice time into farmed, paused and real', () => {
  session('a', 0, 60 * MIN);
  interval('a', 'mute', 0, 10 * MIN);
  silence('a', 20 * MIN, 35 * MIN);
  pause('a', 40 * MIN, 50 * MIN);
  bust('a', 'idle', 35 * MIN);
  bust('a', 'mute', 10 * MIN);

  const a = getUserStats(G, { now: 60 * MIN }).get('a');
  assert.equal(a.vc, 60 * MIN);
  assert.equal(a.farmed, 25 * MIN);
  assert.equal(a.paused, 10 * MIN);
  assert.equal(a.real, 25 * MIN);
  assert.equal(a.bustTotal, 2);
  assert.deepEqual(a.lastBust, { at: 35 * MIN, reason: 'idle' });
});

test('clips open and out-of-period rows to the period', () => {
  session('a', 0, null);
  interval('a', 'deaf', 0, null);

  const a = getUserStats(G, { since: 30 * MIN, now: 60 * MIN }).get('a');
  assert.equal(a.vc, 30 * MIN);
  assert.equal(a.farmed, 30 * MIN);
  assert.equal(a.real, 0);
});

test('farmed time never exceeds voice time', () => {
  session('a', 0, 10 * MIN);
  interval('a', 'mute', 0, 10 * MIN);
  interval('a', 'deaf', 0, 10 * MIN);

  const a = getUserStats(G, { now: 10 * MIN }).get('a');
  assert.equal(a.farmed, 10 * MIN);
  assert.equal(a.real, 0);
});

test('ignores other guilds', () => {
  db.prepare('INSERT INTO voice_sessions (guild_id, user_id, started_at, ended_at, last_seen) VALUES (?, ?, ?, ?, ?)').run(
    'other',
    'a',
    0,
    MIN,
    MIN,
  );
  assert.equal(getUserStats(G, { now: MIN }).size, 0);
});
