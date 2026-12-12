import { EmbedBuilder } from 'discord.js';
import { config } from './config.js';
import { getStats } from './stats.js';

export function formatDuration(ms) {
  if (!ms || ms < 0) return '0 sek';
  if (ms < 1000) return `${(ms / 1000).toFixed(1).replace('.', ',')} sek`;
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

export function buildDashboard({ guild, scope, userIds }) {
  const stats = getStats(guild.id, userIds);
  const showWho = scope.type !== 'user';

  const record = (r) => {
    if (!r) return '–';
    return showWho ? `${formatDuration(r.ms)}\n<@${r.userId}>` : formatDuration(r.ms);
  };

  const idleMinutes = Math.round(config.idleMs / 60_000);
  const kicksVoiceState = stats.enforcements.mute + stats.enforcements.deaf;
  const mutedOrDeaf = stats.mute.total + stats.deaf.total;

  const since = stats.trackingSince
    ? `Målinger fra ${new Date(stats.trackingSince).toLocaleDateString('da-DK')}`
    : 'Ingen målinger endnu';

  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle('🚓 Wrapped Police – dashboard')
    .setDescription(`Visning: **${scope.label}**`)
    .addFields(
      { name: '🔇 Længst tid mutet', value: record(stats.mute.longest), inline: true },
      { name: '🔇 Kortest tid mutet', value: record(stats.mute.shortest), inline: true },
      { name: '\u200b', value: '\u200b', inline: true },
      { name: '🎧 Længst tid deafenet', value: record(stats.deaf.longest), inline: true },
      { name: '🎧 Kortest tid deafenet', value: record(stats.deaf.shortest), inline: true },
      { name: '\u200b', value: '\u200b', inline: true },
      {
        name: `🤫 Inaktiv på mic (efter ${idleMinutes} min)`,
        value: `${formatDuration(stats.silence.total)}\n${times(stats.silence.spans)}`,
        inline: true,
      },
      {
        name: '👢 Smidt ud: mute/deafen',
        value: `${times(kicksVoiceState)}\nmute ${stats.enforcements.mute} · deafen ${stats.enforcements.deaf}`,
        inline: true,
      },
      { name: '👢 Smidt ud: inaktivitet', value: times(stats.enforcements.idle), inline: true },
      { name: '🎙️ Total tid i VC', value: formatDuration(stats.vcTotal), inline: true },
      {
        name: '⏱️ Mutet/deafenet af VC-tid',
        value:
          `${percent(mutedOrDeaf, stats.vcTotal)}\n` +
          `mute ${formatDuration(stats.mute.total)} · deafen ${formatDuration(stats.deaf.total)}`,
        inline: true,
      },
    )
    .setFooter({ text: since });
}
