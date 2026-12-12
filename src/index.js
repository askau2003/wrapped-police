import { Client, Events, GatewayIntentBits } from 'discord.js';
import { config, isExempt } from './config.js';
import { clearDryRunCatch, enforce } from './enforce.js';
import { onVoiceStateUpdate, startIdleWatch } from './idle.js';
import { registerCommands, handleInteraction } from './commands.js';
import { startTracker, stopTracker, trackVoiceState } from './tracker.js';

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMembers],
});

const pending = new Map();

const offenceOf = (state) => {
  if (!state.channelId) return null;
  if (config.watch.has('deaf') && state.selfDeaf) return 'self-deafened';
  if (config.watch.has('mute') && state.selfMute) return 'self-muted';
  return null;
};

client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
  const member = newState.member;
  if (!member || member.user.bot) return;
  if (config.guildIds.size > 0 && !config.guildIds.has(newState.guild.id)) return;

  trackVoiceState(oldState, newState);

  if (config.watch.has('idle')) onVoiceStateUpdate(oldState, newState);

  const key = `${newState.guild.id}:${member.id}`;
  const offence = offenceOf(newState);

  if (!offence) {
    clearDryRunCatch(newState.guild.id, member.id);
    const timer = pending.get(key);
    if (timer) {
      clearTimeout(timer);
      pending.delete(key);
    }
    return;
  }

  if (isExempt(member, newState.channelId)) return;
  if (pending.has(key)) return;

  if (config.graceMs === 0) {
    await enforce(newState, offence);
    return;
  }

  pending.set(
    key,
    setTimeout(async () => {
      pending.delete(key);
      // Re-read live state: the member may have unmuted or left during the grace period.
      const current = newState.guild.voiceStates.cache.get(member.id);
      const stillOffending = current && offenceOf(current);
      if (stillOffending) await enforce(current, stillOffending);
    }, config.graceMs),
  );
});

client.once(Events.ClientReady, (ready) => {
  console.log(
    `Logged in as ${ready.user.tag} — watch=${[...config.watch].join(',')} grace=${config.graceMs}ms idle=${config.idleMs}ms dryRun=${config.dryRun}`,
  );
  if (config.watch.has('idle')) startIdleWatch(ready);
  startTracker(ready);
  registerCommands(ready).catch((err) => console.error('[commands] registration failed:', err));
});

client.on(Events.InteractionCreate, handleInteraction);

const shutdown = () => {
  stopTracker();
  client.destroy().finally(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await client.login(config.token);
