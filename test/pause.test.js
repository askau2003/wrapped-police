import assert from 'node:assert/strict';
import { test } from 'node:test';
import { endPause, isPaused, midnightAfter, remainingToday, startPause } from '../src/pause.js';

const HOUR = 3_600_000;
const day = Date.UTC(2026, 0, 1);
const member = (id) => ({ id, guild: { id: 'guild' }, voice: { channelId: 'vc' } });

test('midnightAfter returns the next local midnight', () => {
  assert.equal(midnightAfter(day + 5 * HOUR), day + 24 * HOUR);
});

test('a pause uses up the daily allowance and ending early keeps the rest', () => {
  const now = day + 10 * HOUR;
  assert.equal(remainingToday('guild', 'a', now), HOUR);

  assert.deepEqual(startPause(member('a'), now), { until: now + HOUR });
  assert.ok(isPaused('guild', 'a'));
  assert.deepEqual(startPause(member('a'), now), { error: 'already-paused' });

  endPause('guild', 'a', now + 20 * 60_000);
  assert.ok(!isPaused('guild', 'a'));
  assert.equal(remainingToday('guild', 'a', now + 20 * 60_000), 40 * 60_000);
  assert.equal(remainingToday('guild', 'a', day + 24 * HOUR + 1), HOUR);
});

test('members outside voice cannot be paused', () => {
  assert.deepEqual(startPause({ ...member('b'), voice: {} }), { error: 'not-in-voice' });
});
