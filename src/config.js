const bool = (value, fallback) => {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
};

const idList = (value) =>
  new Set(
    (value ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean),
  );

const int = (value, fallback) => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
};

const token = process.env.DISCORD_TOKEN;
if (!token) {
  throw new Error('DISCORD_TOKEN is required. A webhook URL alone cannot moderate voice.');
}

const watch = new Set(
  (process.env.WATCH ?? 'mute,deaf,idle')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean),
);
for (const entry of watch) {
  if (!['mute', 'deaf', 'idle'].includes(entry)) {
    throw new Error(`WATCH accepts "mute", "deaf" and "idle", got "${entry}".`);
  }
}

const adminPort = int(process.env.ADMIN_PORT, 0);
const adminHost = process.env.ADMIN_HOST || '127.0.0.1';
const adminPassword = process.env.ADMIN_PASSWORD ?? '';
if (adminPort > 65_535) throw new Error(`ADMIN_PORT must be at most 65535, got ${adminPort}.`);
if (adminPort > 0 && !adminPassword && !['127.0.0.1', '::1', 'localhost'].includes(adminHost)) {
  throw new Error('ADMIN_PASSWORD is required when ADMIN_HOST is not a loopback address.');
}

export const config = {
  token,
  watch,
  guildIds: idList(process.env.GUILD_IDS),
  exemptRoleIds: idList(process.env.EXEMPT_ROLE_IDS),
  exemptUserIds: idList(process.env.EXEMPT_USER_IDS),
  exemptChannelIds: idList(process.env.EXEMPT_CHANNEL_IDS),
  graceMs: int(process.env.GRACE_MS, 900_000),
  idleMs: int(process.env.IDLE_MS, 900_000),
  minSpeechMs: int(process.env.MIN_SPEECH_MS, 2_000),
  pauseMs: int(process.env.PAUSE_MS, 3_600_000),
  webhookUrl: process.env.WEBHOOK_URL ?? '',
  dryRun: bool(process.env.DRY_RUN, false),
  adminPort,
  adminHost,
  adminPassword,
  reason: process.env.REASON ?? 'Farming voice hours for Discord Wrapped',
};

export const isExempt = (member, channelId) =>
  config.exemptUserIds.has(member.id) ||
  config.exemptChannelIds.has(channelId) ||
  member.roles.cache.some((role) => config.exemptRoleIds.has(role.id));
