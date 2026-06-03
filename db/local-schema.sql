PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS app_state (
  key TEXT PRIMARY KEY NOT NULL,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT,
  blob_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL DEFAULT 'upload',
  content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  media_type TEXT NOT NULL DEFAULT 'file',
  size INTEGER NOT NULL DEFAULT 0,
  public_path TEXT NOT NULL DEFAULT '/api/media',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS media_owner_id_idx ON media (owner_id);
CREATE INDEX IF NOT EXISTS media_created_at_idx ON media (created_at);
