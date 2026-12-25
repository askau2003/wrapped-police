import assert from 'node:assert/strict';
import { request } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { createAdminServer } from '../src/admin.js';
import { config } from '../src/config.js';
import { db } from '../src/db.js';
import { endPause, isPaused } from '../src/pause.js';

const channel = { id: 'vc', name: 'General' };
const member = { id: 'u', displayName: '<b>Farmer</b>', user: { bot: false, tag: 'farmer' }, roles: { cache: new Map() } };
member.roles.cache.some = () => false;
const guild = {
  id: 'g',
  name: 'Server',
  members: { cache: new Map([['u', member]]), me: null, fetch: async () => {} },
  channels: { cache: new Map() },
};
const voiceState = { id: 'u', guild, member, channel, channelId: 'vc', selfMute: true, selfDeaf: false };
guild.voiceStates = { cache: new Map([['u', voiceState]]) };
Object.assign(member, { guild, voice: voiceState });
const client = { user: { tag: 'bot#1' }, isReady: () => true, guilds: { cache: new Map([['g', guild]]) } };

const server = createAdminServer(client);
before(() => new Promise((resolve) => server.listen(0, '127.0.0.1', resolve)));
after(() => server.close());
beforeEach(() => {
  config.adminPassword = '';
  endPause('g', 'u');
  db.exec('DELETE FROM pauses; DELETE FROM enforcements');
});

const call = (path, { method = 'GET', headers = {}, body } = {}) =>
  new Promise((resolve, reject) => {
    request({ port: server.address().port, host: '127.0.0.1', path, method, headers, agent: false }, async (res) => {
      let text = '';
      for await (const chunk of res) text += chunk;
      resolve({ status: res.statusCode, headers: res.headers, text });
    })
      .on('error', reject)
      .end(body);
  });
const post = (path, body, type = 'application/json') =>
  call(path, { method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(body) });

test('serves the page and the state', async () => {
  db.prepare('INSERT INTO enforcements (guild_id, user_id, reason, at, dry_run) VALUES (?, ?, ?, ?, ?)').run('g', 'u', 'mute', 5, 1);
  const page = await call('/');
  assert.match(page.headers['content-type'], /text\/html/);

  const body = JSON.parse((await call('/api/state?period=nope')).text);
  assert.equal(body.period, 'all');
  assert.equal(body.guild.voice[0].state, 'muted');
  assert.equal(body.guild.names.u, '<b>Farmer</b>');
  assert.deepEqual(body.guild.busts, [{ userId: 'u', reason: 'mute', at: 5, dryRun: true }]);
  assert.ok(!JSON.stringify(body).includes(config.token));
});

test('pauses and resumes a member', async () => {
  const target = { guildId: 'g', userId: 'u' };
  assert.equal((await post('/api/pause', target)).status, 200);
  assert.ok(isPaused('g', 'u'));
  assert.equal((await post('/api/pause', target)).status, 409);
  assert.equal((await post('/api/resume', target)).status, 200);
  assert.ok(!isPaused('g', 'u'));
});

test('rejects bad writes', async () => {
  assert.equal((await post('/api/pause', { guildId: 'g', userId: 'u' }, 'text/plain')).status, 415);
  assert.equal((await post('/api/pause', { guildId: 'other', userId: 'u' })).status, 404);
  assert.equal((await post('/api/pause', null)).status, 404);
  assert.equal((await post('/api/pause', 'x'.repeat(2_000))).status, 413);
  assert.ok(!isPaused('g', 'u'));
});

test('without a password only local hostnames are accepted', async () => {
  assert.equal((await call('/api/state', { headers: { host: 'evil.example' } })).status, 403);
  assert.equal((await call('/api/state', { headers: { host: 'localhost:8787' } })).status, 200);
});

test('a configured password is required', async () => {
  config.adminPassword = 'hemmelig:kø';
  const auth = (password) => ({ headers: { authorization: `Basic ${Buffer.from(`admin:${password}`).toString('base64')}` } });
  const denied = await call('/');
  assert.equal(denied.status, 401);
  assert.match(denied.headers['www-authenticate'], /^Basic/);
  assert.equal((await call('/', auth('wrong'))).status, 401);
  assert.equal((await call('/', auth('hemmelig:kø'))).status, 200);
});

test('a login is remembered for 30 days and renewed while in use', async (t) => {
  const DAY = 86_400_000;
  config.adminPassword = 'secret';
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const authorization = `Basic ${Buffer.from('admin:secret').toString('base64')}`;
  const login = (await call('/', { headers: { authorization } })).headers['set-cookie'][0];
  assert.match(login, /; HttpOnly; SameSite=Lax$/);
  const cookie = login.split(';')[0];
  const visit = (value) => call('/api/state', { headers: { cookie: `other=1; ${value}` } });

  const fresh = await visit(cookie);
  assert.equal(fresh.status, 200);
  assert.equal(fresh.headers['set-cookie'], undefined);
  assert.equal((await visit(cookie.replace('=', '=9'))).status, 401);
  assert.equal((await visit('wrapped-police-login=')).status, 401);

  t.mock.timers.tick(29 * DAY);
  const renewed = (await visit(cookie)).headers['set-cookie'][0].split(';')[0];
  t.mock.timers.tick(2 * DAY);
  assert.equal((await visit(cookie)).status, 401);
  assert.equal((await visit(renewed)).status, 200);

  config.adminPassword = 'changed';
  assert.equal((await visit(renewed)).status, 401);
});

test('the login cookie is HTTPS-only behind an HTTPS proxy', async () => {
  config.adminPassword = 'secret';
  const authorization = `Basic ${Buffer.from('admin:secret').toString('base64')}`;
  const { headers } = await call('/', { headers: { authorization, 'x-forwarded-proto': 'https' } });
  assert.match(headers['set-cookie'][0], /; Secure$/);
});
