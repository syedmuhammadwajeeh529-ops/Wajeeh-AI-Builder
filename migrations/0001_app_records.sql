CREATE TABLE IF NOT EXISTS app_records (
  id TEXT PRIMARY KEY NOT NULL,
  entity TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  project_id TEXT,
  data TEXT NOT NULL CHECK (json_valid(data)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_app_records_owner_entity
  ON app_records(owner_id, entity);

CREATE INDEX IF NOT EXISTS idx_app_records_project_entity
  ON app_records(owner_id, project_id, entity);

CREATE INDEX IF NOT EXISTS idx_app_records_entity_updated
  ON app_records(entity, updated_at);
