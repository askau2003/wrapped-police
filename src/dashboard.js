import { EmbedBuilder } from 'discord.js';
import { config } from './config.js';
import { getUserStats, trackingSince } from './stats.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const PERIODS = {
  '24h': { label: 'Seneste 24 timer', since: (now) => now - DAY },
  '7d': { label: 'Seneste 7 dage', since: (now) => now - 7 * DAY },
  '30d': { label: 'Seneste 30 dage', since: (now) => now - 30 * DAY },
  year: { label: 'I år', since: (now) => new Date(new Date(now).getFullYear(), 0, 1).getTime() },
  all: { label: 'Altid', since: () => 0 },
};

const REASONS = { mute: 'mute', deaf: 'deafen', idle: 'stilhed' };
const LEADERBOARD_SIZE = 5;

export function formatDuration(ms) {
  if (!ms || ms < 1000) return '0 sek';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d} d ${h} t`;
  if (h > 0) return `${h} t ${m} min`;
  if (m > 0) return `${m} min ${sec} sek`;
  return `${sec} sek`;
}

const times = (n) => `${n} ${n === 1 ? 'gang' : 'gange'}`;

const percent = (part, whole) =>
  whole > 0 ? `${((part / whole) * 100).toLocaleString('da-DK', { maximumFractionDigits: 1 })} %` : '–';

const breakdown = (b) => `mute ${b.mute} · deafen ${b.deaf} · stilhed ${b.idle}`;

const byShame = (a, b) => b.bustTotal - a.bustTotal || b.farmed - a.farmed;

function ranking(users) {
  return [...users]
    .map(([userId, u]) => ({ userId, ...u }))
    .filter((u) => u.bustTotal > 0 || u.farmed >= 1000)
    .sort(byShame);
}

function realRanking(users) {
  return [...users]
    .map(([userId, u]) => ({ userId, ...u }))
    .filter((u) => u.real >= 1000)
    .sort((a, b) => b.real - a.real);
}

function sum(users) {
  const total = { vc: 0, farmed: 0, bustTotal: 0, busts: { mute: 0, deaf: 0, idle: 0 } };
  for (const u of users) {
    total.vc += u.vc;
    total.farmed += u.farmed;
    total.bustTotal += u.bustTotal;
    for (const r of Object.keys(total.busts)) total.busts[r] += u.busts[r];
  }
  return total;
}

function footer(guildId) {
  const since = trackingSince(guildId);
  const parts = [since ? `Målinger fra ${new Date(since).toLocaleDateString('da-DK')}` : 'Ingen målinger endnu'];
  if (config.dryRun) parts.push('DRY_RUN: udsmidningerne er simulerede');
  return { text: parts.join(' · ') };
}

function groupEmbed({ scope, period, users, userIds }) {
  const inScope = userIds ? new Set(userIds) : null;
  const scoped = new Map([...users].filter(([id]) => !inScope || inScope.has(id)));
  const ranked = ranking(scoped);
  const total = sum(scoped.values());

  const leaderboard = ranked
    .slice(0, LEADERBOARD_SIZE)
    .map((u, i) => `${i + 1}. <@${u.userId}> — ${u.bustTotal}× · ${formatDuration(u.farmed)} farmet`)
    .join('\n');

  const realBoard = realRanking(scoped)
    .slice(0, LEADERBOARD_SIZE)
    .map((u, i) => `${i + 1}. <@${u.userId}> — ${formatDuration(u.real)} (${percent(u.real, u.vc)} ægte)`)
    .join('\n');

  return new EmbedBuilder()
    .setColor(0xe03131)
    .setTitle(`🚓 Wrapped Police – ${period.label}`)
    .setDescription(`Visning: **${scope.label}**`)
    .addFields(
      { name: '🏆 Most wanted', value: leaderboard || 'Ingen farmere fanget 🎉' },
      { name: '🎙️ Mest ægte tid', value: realBoard || 'Ingen ægte tid endnu' },
      {
        name: '🚜 Wrapped-løgn',
        value: `${formatDuration(total.farmed)} af ${formatDuration(total.vc)} er farmet (${percent(total.farmed, total.vc)})`,
      },
      { name: `👢 Smidt ud ${times(total.bustTotal)}`, value: breakdown(total.busts) },
    );
}

function userEmbed({ scope, period, users, userId }) {
  const u = users.get(userId) ?? { vc: 0, farmed: 0, real: 0, bustTotal: 0, busts: { mute: 0, deaf: 0, idle: 0 }, lastBust: null };
  const ranked = ranking(users);
  const rank = ranked.findIndex((r) => r.userId === userId);

  const last = u.lastBust
    ? `<t:${Math.floor(u.lastBust.at / 1000)}:R> (${REASONS[u.lastBust.reason]})`
    : 'Aldrig';

  return new EmbedBuilder()
    .setColor(0xe03131)
    .setTitle(`🚓 Straffeattest – ${period.label}`)
    .setDescription(scope.label)
    .addFields(
      {
        name: '🏆 Placering',
        value: rank >= 0 ? `Nr. ${rank + 1} af ${ranked.length} på serveren` : 'Ikke på listen – ren som sne 😇',
      },
      { name: `👢 Smidt ud ${times(u.bustTotal)}`, value: breakdown(u.busts) },
      { name: '🕐 Seneste udsmidning', value: last },
      {
        name: '🚜 Wrapped-løgn',
        value: `Wrapped siger ${formatDuration(u.vc)}, ægte tid er ${formatDuration(u.real)} (${percent(u.real, u.vc)})`,
      },
    );
}

export function buildDashboard({ guild, scope, userIds, periodKey = 'all', now = Date.now() }) {
  const period = PERIODS[periodKey] ?? PERIODS.all;
  const users = getUserStats(guild.id, { since: period.since(now), now });
  const embed =
    scope.type === 'user'
      ? userEmbed({ scope, period, users, userId: userIds[0] })
      : groupEmbed({ scope, period, users, userIds });
  return embed.setFooter(footer(guild.id));
}
