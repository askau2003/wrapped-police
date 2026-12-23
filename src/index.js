import { Client, Events, GatewayIntentBits } from 'discord.js';
import { startAdmin } from './admin.js';
import { config, isExempt } from './config.js';
import { clearDryRunCatch, enforce, graceTimers } from './enforce.js';
import { onVoiceStateUpdate, resetSilenceClock, startIdleWatch } from './idle.js';
import { registerCommands, handleInteraction } from './commands.js';
import { endPause, isPaused, startPauses } from './pause.js';
import { refreshMember, startTracker, stopTracker, trackVoiceState } from './tracker.js';
import { startLiveBoards } from './live.js';

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMembers],
});

const offenceOf = (state) => {
  if (!state.channelId) return null;
  if (config.watch.has('deaf') && state.selfDeaf) return 'self-deafened';
  if (config.watch.has('mute') && state.selfMute) return 'self-muted';
  return null;
};

const tracked = (guildId) => config.guildIds.size === 0 || config.guildIds.has(guildId);

client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
  const member = newState.member;
  if (!member || member.user.bot) return;
  if (!tracked(newState.guild.id)) return;

  if (!newState.channelId) endPause(newState.guild.id, member.id);

  trackVoiceState(oldState, newState);

  if (config.watch.has('idle')) onVoiceStateUpdate(oldState, newState);

  await judge(newState);
});

async function judge(newState) {
  const { member } = newState;
  const key = `${newState.guild.id}:${member.id}`;
  const offence = offenceOf(newState);

  if (!offence) clearDryRunCatch(newState.guild.id, member.id);

  if (!offence || isExempt(member, newState.channelId) || isPaused(newState.guild.id, member.id)) {
    const grace = graceTimers.get(key);
    if (grace) {
      clearTimeout(grace.timer);
      graceTimers.delete(key);
    }
    return;
  }

  if (graceTimers.has(key)) return;

  if (config.graceMs === 0) {
    await enforce(newState, offence);
    return;
  }

  graceTimers.set(key, {
    deadline: Date.now() + config.graceMs,
    timer: setTimeout(async () => {
      graceTimers.delete(key);
      // Re-read live state: the member may have unmuted, left or moved to an exempt channel.
      const current = newState.guild.voiceStates.cache.get(member.id);
      const stillOffending =
        current?.member &&
        !isExempt(current.member, current.channelId) &&
        !isPaused(current.guild.id, member.id) &&
        offenceOf(current);
      if (stillOffending) await enforce(current, stillOffending);
    }, config.graceMs),
  });
}

client.once(Events.ClientReady, async (ready) => {
  console.log(
    `Logged in as ${ready.user.tag} — watch=${[...config.watch].join(',')} grace=${config.graceMs}ms idle=${config.idleMs}ms dryRun=${config.dryRun}`,
  );
  if (config.watch.has('idle')) startIdleWatch(ready);
  // Starting or ending a pause sends no voice update, so timers and statistics are brought up to date here.
  startPauses(ready, (guildId, userId) => {
    const guild = ready.guilds.cache.get(guildId);
    if (!guild) return;
    refreshMember(guild, userId);
    resetSilenceClock(guildId, userId);
    const state = guild.voiceStates.cache.get(userId);
    if (state?.channelId && state.member) judge(state).catch((err) => console.error('[pause] re-judging failed:', err));
  });
  startTracker(ready);
  startLiveBoards(ready);
  startAdmin(ready);
  registerCommands(ready).catch((err) => console.error('[commands] registration failed:', err));

  // Members who were already muted before startup never send a voice update, so they'd escape forever.
  for (const guild of ready.guilds.cache.values()) {
    if (!tracked(guild.id)) continue;
    for (const state of guild.voiceStates.cache.values()) {
      if (!state.channelId || !state.member || state.member.user.bot) continue;
      await judge(state).catch((err) => console.error('[startup] judging voice state failed:', err));
    }
  }
});

client.on(Events.InteractionCreate, handleInteraction);

const shutdown = () => {
  stopTracker();
  client.destroy().finally(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await client.login(config.token);
