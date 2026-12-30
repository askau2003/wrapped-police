import { getVoiceConnection } from '@discordjs/voice';
import { config, isExempt } from './config.js';
import { db } from './db.js';
import { isPaused } from './pause.js';
import { onSpeech } from './speech.js';

const KINDS = ['mute', 'deaf'];
const HEARTBEAT_MS = 30_000;
// A row whose last heartbeat is older than this spans time we weren't watching (restart, outage).
const STALE_MS = 2 * HEARTBEAT_MS;
const SILENCE_TICK_MS = 10_000;
const KICK_MARKER_TTL_MS = 15_000;

const tracked = (guildId) => config.guildIds.size === 0 || config.guildIds.has(guildId);

const q = {
  openSession: db.prepare('SELECT id FROM voice_sessions WHERE guild_id = ? AND user_id = ? AND ended_at IS NULL'),
  insertSession: db.prepare('INSERT INTO voice_sessions (guild_id, user_id, started_at, last_seen) VALUES (?, ?, ?, ?)'),
  closeSession: db.prepare('UPDATE voice_sessions SET ended_at = ?, last_seen = ? WHERE guild_id = ? AND user_id = ? AND ended_at IS NULL'),
  openInterval: db.prepare('SELECT id FROM state_intervals WHERE guild_id = ? AND user_id = ? AND kind = ? AND ended_at IS NULL'),
  insertInterval: db.prepare('INSERT INTO state_intervals (guild_id, user_id, kind, started_at, last_seen) VALUES (?, ?, ?, ?, ?)'),
  closeInterval: db.prepare('UPDATE state_intervals SET ended_at = ?, last_seen = ? WHERE guild_id = ? AND user_id = ? AND kind = ? AND ended_at IS NULL'),
  closeAllIntervals: db.prepare('UPDATE state_intervals SET ended_at = ?, last_seen = ? WHERE guild_id = ? AND user_id = ? AND ended_at IS NULL'),
  listOpenSessions: db.prepare('SELECT guild_id, user_id, last_seen FROM voice_sessions WHERE ended_at IS NULL'),
  beatSessions: db.prepare('UPDATE voice_sessions SET last_seen = ? WHERE ended_at IS NULL AND guild_id IN (SELECT value FROM json_each(?))'),
  beatIntervals: db.prepare('UPDATE state_intervals SET last_seen = ? WHERE ended_at IS NULL AND guild_id IN (SELECT value FROM json_each(?))'),
  insertSilence: db.prepare('INSERT INTO silence_spans (guild_id, user_id, started_at, ended_at) VALUES (?, ?, ?, ?)'),
  insertEnforcement: db.prepare('INSERT INTO enforcements (guild_id, user_id, reason, at, dry_run) VALUES (?, ?, ?, ?, ?)'),
};

// Discord sets self_mute whenever you deafen, so a deafened member counts as 'deaf' only.
const applyState = db.transaction((guildId, userId, inVc, selfMute, selfDeaf, now) => {
  const hasSession = !!q.openSession.get(guildId, userId);
  if (inVc && !hasSession) q.insertSession.run(guildId, userId, now, now);
  if (!inVc && hasSession) q.closeSession.run(now, now, guildId, userId);

  const farming = inVc && !isPaused(guildId, userId);
  const want = { mute: farming && selfMute && !selfDeaf, deaf: farming && selfDeaf };
  for (const kind of KINDS) {
    const isOpen = !!q.openInterval.get(guildId, userId, kind);
    if (want[kind] && !isOpen) q.insertInterval.run(guildId, userId, kind, now, now);
    if (!want[kind] && isOpen) q.closeInterval.run(now, now, guildId, userId, kind);
  }
});

const forceClose = db.transaction((guildId, userId, at) => {
  q.closeSession.run(at, at, guildId, userId);
  q.closeAllIntervals.run(at, at, guildId, userId);
});

const pendingKicks = new Map();

const reasonOf = (state, offence) => (!String(offence).startsWith('self-') ? 'idle' : state.selfDeaf ? 'deaf' : 'mute');

// Only counted once Discord confirms the member left voice, so a disconnect that silently fails never counts.
export function markPendingKick(state, offence) {
  pendingKicks.set(`${state.guild.id}:${state.id}`, { reason: reasonOf(state, offence), expires: Date.now() + KICK_MARKER_TTL_MS });
}

export function recordDryRunKick(state, offence) {
  try {
    q.insertEnforcement.run(state.guild.id, state.id, reasonOf(state, offence), Date.now(), 1);
  } catch (err) {
    console.error('[tracker] recordDryRunKick failed:', err);
  }
}

// Exempt members and channels are allowed to mute, so their time would skew the farming numbers.
const counted = (vs) => !!vs.channelId && !(vs.member && isExempt(vs.member, vs.channelId));

export function clearPendingKick(state) {
  pendingKicks.delete(`${state.guild.id}:${state.id}`);
}

// A silent stretch only counts once it reaches IDLE_MS, and then in full. It is only logged while the member
// could be judged for it, so it never overlaps mute/deafen time, at the cost of a few seconds when the bot's
// own idle clock started earlier than ours. That lag is also why an idle kick skips the IDLE_MS check: our
// stretch can be a few seconds short of it, and the kick proves the member was idle.
const silence = new Map();
const listened = new WeakSet();
let getConnection = getVoiceConnection;

const closeSilence = (key, now, { kicked = false } = {}) => {
  const entry = silence.get(key);
  if (!entry) return;
  silence.delete(key);
  if (!kicked && now - entry.lastActive < config.idleMs) return;
  if (now > entry.lastActive) q.insertSilence.run(entry.guildId, entry.userId, entry.lastActive, now);
};

const watchedChannel = (guildId) => getConnection(guildId)?.joinConfig?.channelId ?? null;

const silenceEligible = (vs, channelId) =>
  !!channelId &&
  vs.channelId === channelId &&
  !vs.member?.user?.bot &&
  !vs.selfMute &&
  !vs.selfDeaf &&
  !isPaused(vs.guild.id, vs.id) &&
  !(vs.member && isExempt(vs.member, channelId));

function attachSpeaking(guildId, receiver) {
  if (!receiver?.speaking || listened.has(receiver.speaking)) return;
  listened.add(receiver.speaking);
  onSpeech(receiver.speaking, (userId) => {
    const key = `${guildId}:${userId}`;
    const entry = silence.get(key);
    if (!entry) return;
    const now = Date.now();
    closeSilence(key, now);
    silence.set(key, { ...entry, lastActive: now });
  });
}

function silenceTick(client, now) {
  for (const guild of client.guilds.cache.values()) {
    if (!tracked(guild.id)) continue;
    const channelId = watchedChannel(guild.id);

    const present = new Set();
    if (channelId) {
      attachSpeaking(guild.id, getConnection(guild.id).receiver);
      for (const vs of guild.voiceStates.cache.values()) {
        if (!silenceEligible(vs, channelId)) continue;
        const key = `${guild.id}:${vs.id}`;
        present.add(key);
        if (silence.get(key)?.channelId === channelId) continue;
        closeSilence(key, now);
        silence.set(key, { guildId: guild.id, userId: vs.id, channelId, lastActive: now });
      }
    }
    for (const [key, entry] of silence) {
      if (entry.guildId === guild.id && !present.has(key)) closeSilence(key, now);
    }
  }
}

export function trackVoiceState(oldState, newState) {
  try {
    const guildId = newState.guild.id;
    const userId = newState.id;
    const now = Date.now();
    const key = `${guildId}:${userId}`;

    let kickedForIdle = false;
    if (oldState.channelId && !newState.channelId) {
      const marker = pendingKicks.get(key);
      pendingKicks.delete(key);
      if (marker && marker.expires > now) {
        q.insertEnforcement.run(guildId, userId, marker.reason, now, 0);
        kickedForIdle = marker.reason === 'idle';
      }
    }

    const watched = watchedChannel(guildId);
    if (silenceEligible(newState, watched)) {
      if (!silence.has(key)) silence.set(key, { guildId, userId, channelId: watched, lastActive: now });
    } else {
      closeSilence(key, now, { kicked: kickedForIdle });
    }

    applyState(guildId, userId, counted(newState), !!newState.selfMute, !!newState.selfDeaf, now);
  } catch (err) {
    console.error('[tracker] trackVoiceState failed:', err);
  }
}

export function refreshMember(guild, userId) {
  try {
    const now = Date.now();
    const key = `${guild.id}:${userId}`;
    const vs = guild.voiceStates.cache.get(userId);
    if (!vs || !silenceEligible(vs, watchedChannel(guild.id))) closeSilence(key, now);
    if (vs) applyState(guild.id, userId, counted(vs), !!vs.selfMute, !!vs.selfDeaf, now);
  } catch (err) {
    console.error('[tracker] refreshMember failed:', err);
  }
}

let healthy = new Set();

function reconcile(client) {
  const now = Date.now();
  healthy = new Set();
  for (const guild of client.guilds.cache.values()) {
    if (tracked(guild.id) && guild.available) healthy.add(guild.id);
  }

  // Rows for guilds we left, or that went stale while we weren't watching, end at their last heartbeat.
  for (const row of q.listOpenSessions.all()) {
    const gone = !client.guilds.cache.has(row.guild_id) || !tracked(row.guild_id);
    const stale = healthy.has(row.guild_id) && now - row.last_seen > STALE_MS;
    if (gone || stale) forceClose(row.guild_id, row.user_id, row.last_seen);
  }

  const live = new Set();
  for (const id of healthy) {
    for (const vs of client.guilds.cache.get(id).voiceStates.cache.values()) {
      if (!counted(vs) || vs.member?.user?.bot) continue;
      live.add(`${id}:${vs.id}`);
      applyState(id, vs.id, true, !!vs.selfMute, !!vs.selfDeaf, now);
    }
  }

  for (const row of q.listOpenSessions.all()) {
    if (healthy.has(row.guild_id) && !live.has(`${row.guild_id}:${row.user_id}`)) {
      forceClose(row.guild_id, row.user_id, row.last_seen);
    }
  }
}

function beat(now) {
  const ids = JSON.stringify([...healthy]);
  q.beatSessions.run(now, ids);
  q.beatIntervals.run(now, ids);
}

function heartbeat(client) {
  const now = Date.now();
  reconcile(client);
  beat(now);
  for (const [key, marker] of pendingKicks) if (marker.expires <= now) pendingKicks.delete(key);
}

let timers = [];

export function startTracker(client, { connectionLookup } = {}) {
  if (connectionLookup) getConnection = connectionLookup;
  reconcile(client);
  timers = [
    setInterval(() => {
      try { heartbeat(client); } catch (err) { console.error('[tracker] heartbeat failed:', err); }
    }, HEARTBEAT_MS),
    setInterval(() => {
      try { silenceTick(client, Date.now()); } catch (err) { console.error('[tracker] silence tick failed:', err); }
    }, SILENCE_TICK_MS),
  ];
  console.log('[tracker] voice statistics tracking started');
}

// Rows stay open on shutdown so a long mute isn't split by a quick restart.
export function stopTracker() {
  for (const t of timers) clearInterval(t);
  timers = [];
  try {
    const now = Date.now();
    for (const key of [...silence.keys()]) closeSilence(key, now);
    beat(now);
  } catch (err) {
    console.error('[tracker] stopTracker failed:', err);
  }
}
