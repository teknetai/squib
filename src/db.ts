// Storage layer — Node's built-in SQLite (no native deps).
// Swap this module for a Postgres/Timescale-backed one in production;
// the rest of the app only touches the exported `db` handle.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';

const DATA_DIR = process.env.DATA_DIR || 'data';
mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(`${DATA_DIR}/squib.db`);

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS hosts (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    name             TEXT NOT NULL,
    address          TEXT NOT NULL,
    grp              TEXT DEFAULT 'Ungrouped',
    type             TEXT DEFAULT 'server',
    enabled          INTEGER DEFAULT 1,
    status           TEXT DEFAULT 'unknown',
    last_rtt         REAL,
    last_loss        REAL,
    last_check       INTEGER,
    consecutive_fail INTEGER DEFAULT 0,
    consecutive_ok   INTEGER DEFAULT 0,
    created_at       INTEGER
  );

  CREATE TABLE IF NOT EXISTS samples (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    host_id INTEGER NOT NULL,
    ts      INTEGER NOT NULL,
    rtt     REAL,
    loss    REAL,
    alive   INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_samples_host_ts ON samples(host_id, ts);

  CREATE TABLE IF NOT EXISTS events (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    host_id INTEGER NOT NULL,
    ts      INTEGER NOT NULL,
    type    TEXT,
    message TEXT
  );

  CREATE TABLE IF NOT EXISTS incidents (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    host_id     INTEGER NOT NULL,
    opened_at   INTEGER NOT NULL,
    resolved_at INTEGER,
    severity    TEXT,
    title       TEXT,
    message     TEXT
  );

  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT
  );
`);

export default db;
