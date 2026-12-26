import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDashboard } from '../src/dashboard.js';
import { db } from '../src/db.js';

const MIN = 60_000;

test('ranks members by farmed time, not disconnects', () => {
  const session = db.prepare(
    "INSERT INTO voice_sessions (guild_id, user_id, started_at, ended_at, last_seen) VALUES ('g', ?, 0, ?, 0)",
  );
  const mute = db.prepare(
    "INSERT INTO state_intervals (guild_id, user_id, kind, started_at, ended_at, last_seen) VALUES ('g', ?, 'mute', 0, ?, 0)",
  );
  const bust = db.prepare("INSERT INTO enforcements (guild_id, user_id, reason, at) VALUES ('g', ?, 'mute', 1)");
  for (const [user, farmed] of [['often', 10], ['long', 30]]) {
    session.run(user, 60 * MIN);
    mute.run(user, farmed * MIN);
  }
  bust.run('often');
  bust.run('often');

  const fields = (scope, userIds) =>
    buildDashboard({ guild: { id: 'g' }, scope, userIds, now: 60 * MIN }).toJSON().fields;

  const board = fields({ type: 'guild', label: 'Everyone' })[0];
  assert.equal(board.name, '🏆 Most farmed time');
  assert.deepEqual(board.value.split('\n'), [
    '1. <@long> — 30m 0s (50% farmed) · disconnected 0 times',
    '2. <@often> — 10m 0s (16.7% farmed) · disconnected 2 times',
  ]);
  assert.equal(fields({ type: 'user', label: 'Often' }, ['often'])[0].value, '#2 of 2 in the server');
});
