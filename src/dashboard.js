import { EmbedBuilder } from 'discord.js';
import { config } from './config.js';
import { blank, getUserStats, trackingSince } from './stats.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const PERIODS = {
  '24h': { label: 'Last 24 hours', since: (now) => now - DAY },
  '7d': { label: 'Last 7 days', since: (now) => now - 7 * DAY },
  '30d': { label: 'Last 30 days', since: (now) => now - 30 * DAY },
  year: { label: 'This year', since: (now) => new Date(new Date(now).getFullYear(), 0, 1).getTime() },
  all: { label: 'All time', since: () => 0 },
};

const REASONS = { mute: 'mute', deaf: 'deafen', idle: 'silence' };
const LEADERBOARD_SIZE = 5;

function formatDuration(ms) {
  if (!ms || ms < 1000) return '0s';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}

const times = (n) => `${n} ${n === 1 ? 'time' : 'times'}`;

const percent = (part, whole) =>
  whole > 0 ? `${((part / whole) * 100).toLocaleString('en-GB', { maximumFractionDigits: 1 })}%` : '–';

const breakdown = (b) => `mute ${b.mute} · deafen ${b.deaf} · silence ${b.idle}`;

const rankBy = (users, keep, order) =>
  [...users]
    .map(([userId, u]) => ({ userId, ...u }))
    .filter(keep)
    .sort(order);

const farmedRanking = (users) => rankBy(users, (u) => u.farmed >= 1000, (a, b) => b.farmed - a.farmed);

const realRanking = (users) => rankBy(users, (u) => u.real >= 1000, (a, b) => b.real - a.real);

function sum(users) {
  const total = { vc: 0, farmed: 0, paused: 0, bustTotal: 0, busts: { mute: 0, deaf: 0, idle: 0 } };
  for (const u of users) {
    total.vc += u.vc;
    total.farmed += u.farmed;
    total.paused += u.paused;
    total.bustTotal += u.bustTotal;
    for (const r of Object.keys(total.busts)) total.busts[r] += u.busts[r];
  }
  return total;
}

function footer(guildId) {
  const since = trackingSince(guildId);
  const parts = [since ? `Tracking since ${new Date(since).toLocaleDateString('en-GB')}` : 'No data yet'];
  if (config.dryRun) parts.push('DRY_RUN: disconnects are simulated');
  return { text: parts.join(' · ') };
}

function groupEmbed({ scope, period, users, userIds }) {
  const inScope = userIds ? new Set(userIds) : null;
  const scoped = new Map([...users].filter(([id]) => !inScope || inScope.has(id)));
  const ranked = farmedRanking(scoped);
  const total = sum(scoped.values());

  const leaderboard = ranked
    .slice(0, LEADERBOARD_SIZE)
    .map((u, i) => `${i + 1}. <@${u.userId}> — ${formatDuration(u.farmed)} (${percent(u.farmed, u.vc)} farmed) · disconnected ${times(u.bustTotal)}`)
    .join('\n');

  const realBoard = realRanking(scoped)
    .slice(0, LEADERBOARD_SIZE)
    .map((u, i) => `${i + 1}. <@${u.userId}> — ${formatDuration(u.real)} (${percent(u.real, u.vc)} real)`)
    .join('\n');

  return new EmbedBuilder()
    .setColor(0xe03131)
    .setTitle(`🚓 Wrapped Police – ${period.label}`)
    .setDescription(`Showing: **${scope.label}**`)
    .addFields(
      { name: '🏆 Most farmed time', value: leaderboard || 'No farmed time yet 🎉' },
      { name: '🎙️ Most real time', value: realBoard || 'No real time yet' },
      {
        name: '🚜 The Wrapped lie',
        value: [
          `${formatDuration(total.farmed)} of ${formatDuration(total.vc)} was farmed (${percent(total.farmed, total.vc)})`,
          ...(total.paused > 0 ? [`${formatDuration(total.paused)} was paused (${percent(total.paused, total.vc)})`] : []),
        ].join('\n'),
      },
      { name: `👢 Disconnected ${times(total.bustTotal)}`, value: breakdown(total.busts) },
    );
}

function userEmbed({ scope, period, users, userId }) {
  const u = users.get(userId) ?? blank();
  const ranked = farmedRanking(users);
  const rank = ranked.findIndex((r) => r.userId === userId);

  const last = u.lastBust
    ? `<t:${Math.floor(u.lastBust.at / 1000)}:R> (${REASONS[u.lastBust.reason]})`
    : 'Never';

  return new EmbedBuilder()
    .setColor(0xe03131)
    .setTitle(`🚓 Rap sheet – ${period.label}`)
    .setDescription(scope.label)
    .addFields(
      {
        name: '🏆 Farmed time rank',
        value: rank >= 0 ? `#${rank + 1} of ${ranked.length} in the server` : 'Not on the list – no farmed time 😇',
      },
      { name: `👢 Disconnected ${times(u.bustTotal)}`, value: breakdown(u.busts) },
      { name: '🕐 Last disconnect', value: last },
      {
        name: '🚜 The Wrapped lie',
        value: [
          `Wrapped says ${formatDuration(u.vc)}`,
          `Real time: ${formatDuration(u.real)} (${percent(u.real, u.vc)})`,
          `Farmed: ${formatDuration(u.farmed)} (${percent(u.farmed, u.vc)})`,
          `Paused: ${formatDuration(u.paused)} (${percent(u.paused, u.vc)})`,
        ].join('\n'),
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
