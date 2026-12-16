import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const path = process.env.DB_PATH || './data/wrapped-police.db';
if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });

export const db = new Database(path);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');

// All timestamps are unix milliseconds. An open row has ended_at = NULL.
// last_seen is bumped by a heartbeat, so a crash can close open rows at a sane time.
db.exec(`
  CREATE TABLE IF NOT EXISTS voice_sessions (
    id         INTEGER PRIMARY KEY,
    guild_id   TEXT    NOT NULL,
    user_id    TEXT    NOT NULL,
    started_at INTEGER NOT NULL,
    ended_at   INTEGER,
    last_seen  INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_guild_user ON voice_sessions (guild_id, user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_open ON voice_sessions (ended_at) WHERE ended_at IS NULL;

  CREATE TABLE IF NOT EXISTS state_intervals (
    id         INTEGER PRIMARY KEY,
    guild_id   TEXT    NOT NULL,
    user_id    TEXT    NOT NULL,
    kind       TEXT    NOT NULL CHECK (kind IN ('mute', 'deaf')),
    started_at INTEGER NOT NULL,
    ended_at   INTEGER,
    last_seen  INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_intervals_guild_user ON state_intervals (guild_id, user_id, kind);
  CREATE INDEX IF NOT EXISTS idx_intervals_open ON state_intervals (ended_at) WHERE ended_at IS NULL;

  CREATE TABLE IF NOT EXISTS silence_spans (
    id         INTEGER PRIMARY KEY,
    guild_id   TEXT    NOT NULL,
    user_id    TEXT    NOT NULL,
    started_at INTEGER NOT NULL,
    ended_at   INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_silence_guild_user ON silence_spans (guild_id, user_id);

  CREATE TABLE IF NOT EXISTS enforcements (
    id       INTEGER PRIMARY KEY,
    guild_id TEXT    NOT NULL,
    user_id  TEXT    NOT NULL,
    reason   TEXT    NOT NULL CHECK (reason IN ('mute', 'deaf', 'idle')),
    at       INTEGER NOT NULL,
    dry_run  INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_enforcements_guild_user ON enforcements (guild_id, user_id);

  CREATE TABLE IF NOT EXISTS pauses (
    id         INTEGER PRIMARY KEY,
    guild_id   TEXT    NOT NULL,
    user_id    TEXT    NOT NULL,
    started_at INTEGER NOT NULL,
    until      INTEGER NOT NULL,
    ended_at   INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_pauses_guild_user ON pauses (guild_id, user_id);

  CREATE TABLE IF NOT EXISTS live_boards (
    guild_id   TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL,
    message_id TEXT NOT NULL
  );
`);

if (!db.prepare('PRAGMA table_info(enforcements)').all().some((c) => c.name === 'dry_run')) {
  db.exec('ALTER TABLE enforcements ADD COLUMN dry_run INTEGER NOT NULL DEFAULT 0');
}
