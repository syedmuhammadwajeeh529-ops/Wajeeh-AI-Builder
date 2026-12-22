CREATE TABLE IF NOT EXISTS project_version_snapshots (
  version_id VARCHAR(128) NOT NULL PRIMARY KEY,
  project_id VARCHAR(128) NOT NULL,
  owner_id VARCHAR(128) NOT NULL,
  files JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_snapshot_project_owner (project_id, owner_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
