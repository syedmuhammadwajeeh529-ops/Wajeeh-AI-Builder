CREATE TABLE IF NOT EXISTS app_migrations (
  owner_id TEXT NOT NULL,
  migration_key TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, migration_key)
);
