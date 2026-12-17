import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const load = (env) =>
  spawnSync(process.execPath, ['--input-type=module', '-e', "await import('./src/config.js')"], {
    env: { PATH: process.env.PATH, ...env },
    encoding: 'utf8',
  });

test('defaults match the documented values', async () => {
  const { config } = await import('../src/config.js');
  assert.deepEqual([...config.watch], ['mute', 'deaf', 'idle']);
  assert.equal(config.graceMs, 900_000);
  assert.equal(config.idleMs, 900_000);
  assert.equal(config.pauseMs, 3_600_000);
  assert.equal(config.dryRun, false);
});

test('a missing token is rejected', () => {
  assert.match(load({}).stderr, /DISCORD_TOKEN is required/);
});

test('an unknown WATCH entry is rejected', () => {
  assert.match(load({ DISCORD_TOKEN: 'x', WATCH: 'mute,afk' }).stderr, /WATCH accepts/);
});
