import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const dbPath = process.env.DATABASE_PATH || './server/data/incident.db';
if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });

export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  incident_type TEXT NOT NULL,
  site_name TEXT NOT NULL,
  site_address TEXT,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  closed_at TEXT,
  owner_token_hash TEXT NOT NULL,
  invite_token_hash TEXT NOT NULL,
  reviewer_token_hash TEXT
);
CREATE TABLE IF NOT EXISTS participants (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES incidents(id),
  name TEXT NOT NULL,
  organization TEXT,
  role TEXT NOT NULL,
  session_token_hash TEXT,
  joined_at TEXT NOT NULL,
  left_at TEXT,
  connected INTEGER NOT NULL DEFAULT 0,
  last_seen_at TEXT,
  latitude REAL,
  longitude REAL,
  location_accuracy REAL,
  location_updated_at TEXT,
  last_location_event_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_participants_incident ON participants(incident_id);
CREATE TABLE IF NOT EXISTS drones (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES incidents(id),
  name TEXT NOT NULL,
  state TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  heading REAL NOT NULL DEFAULT 0,
  battery REAL NOT NULL DEFAULT 100,
  telemetry_json TEXT NOT NULL,
  warnings_json TEXT NOT NULL DEFAULT '[]',
  feed_status TEXT NOT NULL DEFAULT 'simulated',
  feed_url TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_drones_incident ON drones(incident_id);
CREATE TABLE IF NOT EXISTS annotations (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES incidents(id),
  creator_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  description TEXT,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  radius_m REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_annotations_incident ON annotations(incident_id);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES incidents(id),
  sender_id TEXT NOT NULL,
  recipient_type TEXT NOT NULL,
  recipient_id TEXT,
  recipient_role TEXT,
  priority TEXT NOT NULL DEFAULT 'normal',
  kind TEXT NOT NULL DEFAULT 'message',
  body TEXT NOT NULL,
  latitude REAL,
  longitude REAL,
  attachment_id TEXT,
  created_at TEXT NOT NULL,
  ack_json TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_messages_incident ON messages(incident_id, created_at);
CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES incidents(id),
  content_type TEXT NOT NULL,
  data BLOB NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  incident_id TEXT NOT NULL REFERENCES incidents(id),
  event_type TEXT NOT NULL,
  actor_id TEXT,
  occurred_at TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_events_incident_order ON events(incident_id, id);
`);

export function isoNow() { return new Date().toISOString(); }
export function parseJson(value, fallback = {}) {
  try { return JSON.parse(value); } catch { return fallback; }
}
