import { PermissionFlagsBits } from 'discord.js';
import { config } from './config.js';
import { clearPendingKick, markPendingKick } from './tracker.js';
import { logEvent } from './webhook.js';

export async function enforce(state, offence) {
  const member = state.member;
  const channel = state.channel;

  if (!state.guild.members.me?.permissions.has(PermissionFlagsBits.MoveMembers)) {
    await logEvent({ level: 'error', title: 'Missing permission', member, channel, details: 'Bot lacks Move Members' });
    return;
  }

  if (config.dryRun) {
    await logEvent({ level: 'skipped', title: `Would disconnect (${offence})`, member, channel, details: 'DRY_RUN=true' });
    return;
  }

  // Marked before the call: the gateway's leave event can arrive before disconnect() resolves.
  markPendingKick(state, offence);
  try {
    await member.voice.disconnect(`${config.reason}: ${offence}`);
    await logEvent({ level: 'acted', title: `🚜 Hour farmer caught — disconnected (${offence})`, member, channel });
  } catch (error) {
    clearPendingKick(state);
    await logEvent({ level: 'error', title: 'Failed to disconnect', member, channel, details: error.message });
  }
}
