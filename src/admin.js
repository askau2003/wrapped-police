import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { PermissionFlagsBits } from 'discord.js';
import { config, isExempt } from './config.js';
import { PERIODS } from './dashboard.js';
import { db } from './db.js';
import { timers } from './live.js';
import { endPause, pausedUntil, remainingToday, startPause } from './pause.js';
import { getUserStats, trackingSince } from './stats.js';
import { logEvent } from './webhook.js';

const page = readFileSync(new URL('./admin.html', import.meta.url));
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const MAX_BODY_BYTES = 1_024;
const MAX_NAME_LOOKUPS = 100;
const LOGIN_COOKIE = 'wrapped-police-login';
const DAY_MS = 86_400_000;
const LOGIN_MS = 30 * DAY_MS;

const recent = db.prepare(
  'SELECT user_id, reason, at, dry_run FROM enforcements WHERE guild_id = ? ORDER BY at DESC, id DESC LIMIT 20',
);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const digest = (value) => createHash('sha256').update(value).digest();

const sameSecret = (a, b) => timingSafeEqual(digest(a), digest(b));

// Keyed with the bot token too, so a leaked cookie can't be used to guess the password offline.
const sign = (expires) =>
  createHmac('sha256', JSON.stringify([config.token, config.adminPassword])).update(String(expires)).digest('base64url');

function loginExpiry(req) {
  const prefix = `${LOGIN_COOKIE}=`;
  const cookie = (req.headers.cookie ?? '').split('; ').find((entry) => entry.startsWith(prefix));
  const [expires, signature = ''] = (cookie?.slice(prefix.length) ?? '').split('.');
  return sameSecret(signature, sign(expires)) && Number(expires) > Date.now() ? Number(expires) : 0;
}

function loginCookie(req) {
  const expires = Date.now() + LOGIN_MS;
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  return `${LOGIN_COOKIE}=${expires}.${sign(expires)}; Max-Age=${LOGIN_MS / 1000}; Path=/; HttpOnly; SameSite=Lax${secure}`;
}

// Returns a login cookie to set when the browser needs a new one.
function authorize(req) {
  if (!config.adminPassword) {
    // Blocks DNS rebinding: a hostile website can point its own name at 127.0.0.1.
    if (!LOCAL_HOST.test(req.headers.host ?? '')) throw new HttpError(403, 'Set ADMIN_PASSWORD to use another hostname.');
    return undefined;
  }
  const expiry = loginExpiry(req);
  if (expiry) return expiry - Date.now() < LOGIN_MS - DAY_MS ? loginCookie(req) : undefined;
  const [scheme, encoded = ''] = (req.headers.authorization ?? '').split(' ');
  const credentials = Buffer.from(encoded, 'base64').toString();
  const password = credentials.slice(credentials.indexOf(':') + 1);
  if (scheme.toLowerCase() !== 'basic' || !sameSecret(password, config.adminPassword)) {
    throw new HttpError(401, 'Password required.');
  }
  return loginCookie(req);
}

const activeGuilds = (client) =>
  [...client.guilds.cache.values()].filter((guild) => config.guildIds.size === 0 || config.guildIds.has(guild.id));

const lookedUp = new Set();

// Runs in the background, so the names show up on a later refresh instead of delaying this one.
function lookUpNames(guild, userIds) {
  const missing = userIds
    .filter((id) => !guild.members.cache.has(id) && !lookedUp.has(`${guild.id}:${id}`))
    .slice(0, MAX_NAME_LOOKUPS);
  if (missing.length === 0) return;
  for (const id of missing) lookedUp.add(`${guild.id}:${id}`);
  guild.members.fetch({ user: missing }).catch((err) => console.warn('[admin] could not look up names:', err.message));
}

function guildState(guild, periodKey, now) {
  const deadlines = new Map(timers(guild, now).rows.map((row) => [row.userId, row.deadline]));
  const voice = [...guild.voiceStates.cache.values()]
    .filter((vs) => vs.channelId && vs.member && !vs.member.user.bot)
    .map((vs) => ({
      userId: vs.id,
      channel: vs.channel?.name ?? vs.channelId,
      state: vs.selfDeaf ? 'deafened' : vs.selfMute ? 'muted' : 'unmuted',
      exempt: isExempt(vs.member, vs.channelId),
      pausedUntil: pausedUntil(guild.id, vs.id),
      pauseLeft: remainingToday(guild.id, vs.id, now),
      deadline: deadlines.get(vs.id) ?? null,
    }))
    .sort((a, b) => (a.deadline ?? Infinity) - (b.deadline ?? Infinity) || a.userId.localeCompare(b.userId));

  const stats = [...getUserStats(guild.id, { since: PERIODS[periodKey].since(now), now })]
    .map(([userId, { vc, real, farmed, paused, bustTotal }]) => ({ userId, vc, real, farmed, paused, bustTotal }))
    .sort((a, b) => b.bustTotal - a.bustTotal || b.farmed - a.farmed || b.vc - a.vc);
  const busts = recent.all(guild.id).map((r) => ({ userId: r.user_id, reason: r.reason, at: r.at, dryRun: !!r.dry_run }));

  const userIds = [...new Set([...voice, ...stats, ...busts].map((row) => row.userId))];
  lookUpNames(guild, userIds);
  const names = {};
  for (const id of userIds) {
    const member = guild.members.cache.get(id);
    if (member) names[id] = member.displayName;
  }

  return {
    id: guild.id,
    canDisconnect: !!guild.members.me?.permissions.has(PermissionFlagsBits.MoveMembers),
    trackingSince: trackingSince(guild.id),
    voice,
    stats,
    busts,
    names,
  };
}

function state(client, params) {
  const now = Date.now();
  const guilds = activeGuilds(client);
  const guild = guilds.find((g) => g.id === params.get('guild')) ?? guilds[0];
  const periodKey = Object.hasOwn(PERIODS, params.get('period') ?? '') ? params.get('period') : 'all';
  return {
    now,
    bot: client.user.tag,
    connected: client.isReady(),
    uptime: process.uptime() * 1000,
    periods: Object.entries(PERIODS).map(([key, { label }]) => ({ key, label })),
    period: periodKey,
    guilds: guilds.map(({ id, name }) => ({ id, name })),
    guild: guild ? guildState(guild, periodKey, now) : null,
    settings: {
      dryRun: config.dryRun,
      watch: [...config.watch],
      graceMs: config.graceMs,
      idleMs: config.idleMs,
      pauseMs: config.pauseMs,
      webhook: !!config.webhookUrl,
      exemptUsers: config.exemptUserIds.size,
      exemptRoles: config.exemptRoleIds.size,
      exemptChannels: config.exemptChannelIds.size,
    },
  };
}

async function readJson(req) {
  // Other websites can't send this type without a CORS preflight, which is never granted.
  if (req.headers['content-type'] !== 'application/json') throw new HttpError(415, 'Expected application/json.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Request too large.');
    chunks.push(chunk);
  }
  try {
    return Object(JSON.parse(Buffer.concat(chunks).toString()));
  } catch {
    throw new HttpError(400, 'Invalid JSON.');
  }
}

const PAUSE_ERRORS = {
  'not-in-voice': 'That member is not in a voice channel.',
  'already-paused': 'That member is already paused.',
  'quota-used': "That member has used today's pause.",
};

async function changePause(client, req, action) {
  const { guildId, userId } = await readJson(req);
  const guild = activeGuilds(client).find((g) => g.id === guildId);
  const member = guild?.voiceStates.cache.get(userId)?.member;
  if (!member || member.user.bot) throw new HttpError(404, PAUSE_ERRORS['not-in-voice']);

  if (action === 'pause') {
    const { error } = startPause(member);
    if (error) throw new HttpError(409, PAUSE_ERRORS[error]);
  } else if (!endPause(guild.id, member.id)) {
    throw new HttpError(409, 'That member is not paused.');
  }
  logEvent({
    level: 'skipped',
    title: action === 'pause' ? 'Paused' : 'Resumed',
    member,
    channel: member.voice.channel,
    details: 'by admin dashboard',
  });
  return { ok: true };
}

async function route(client, req) {
  const { pathname, searchParams } = new URL(req.url, 'http://localhost');
  const key = `${req.method} ${pathname}`;
  if (key === 'GET /') return page;
  if (key === 'GET /api/state') return state(client, searchParams);
  if (key === 'POST /api/pause') return changePause(client, req, 'pause');
  if (key === 'POST /api/resume') return changePause(client, req, 'resume');
  throw new HttpError(404, 'Not found.');
}

const HEADERS = {
  'cache-control': 'no-store',
  'content-security-policy':
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
};

export function createAdminServer(client) {
  return createServer(async (req, res) => {
    let status = 200;
    let body;
    const headers = { ...HEADERS };
    try {
      const cookie = authorize(req);
      if (cookie) headers['set-cookie'] = cookie;
      body = await route(client, req);
    } catch (err) {
      status = err instanceof HttpError ? err.status : 500;
      if (status === 500) console.error('[admin] request failed:', err);
      if (status === 401) headers['www-authenticate'] = 'Basic realm="wrapped-police", charset="UTF-8"';
      if (status === 413) headers.connection = 'close';
      body = { error: status === 500 ? 'Something went wrong.' : err.message };
    }
    const isPage = body === page;
    headers['content-type'] = isPage ? 'text/html; charset=utf-8' : 'application/json';
    res.writeHead(status, headers).end(isPage ? page : JSON.stringify(body));
  });
}

export function startAdmin(client) {
  if (config.adminPort === 0) return;
  const { adminHost: host, adminPort: port } = config;
  createAdminServer(client)
    .on('error', (err) => console.error('[admin] dashboard failed:', err.message))
    .listen(port, host, () => console.log(`[admin] dashboard on http://${host.includes(':') ? `[${host}]` : host}:${port}`));
}
