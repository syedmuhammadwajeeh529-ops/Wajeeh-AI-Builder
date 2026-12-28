CREATE TABLE IF NOT EXISTS deployment_artifacts (
  id VARCHAR(128) NOT NULL PRIMARY KEY,
  owner_id VARCHAR(128) NOT NULL,
  project_id VARCHAR(128) NOT NULL,
  source_version_id VARCHAR(128) NOT NULL,
  sha256 CHAR(64) NOT NULL,
  byte_size BIGINT UNSIGNED NOT NULL,
  file_count INT UNSIGNED NOT NULL,
  archive LONGBLOB NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_deployment_artifact_source_version (owner_id, project_id, source_version_id),
  KEY idx_deployment_artifacts_project_owner_created (project_id, owner_id, created_at),
  CONSTRAINT fk_deployment_artifacts_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
