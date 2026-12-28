ALTER TABLE deployments
  ADD COLUMN artifact_id VARCHAR(128) NULL AFTER source_version_id,
  ADD KEY idx_deployments_artifact_owner (artifact_id, owner_id);

CREATE TABLE IF NOT EXISTS deployment_logs (
  id VARCHAR(128) NOT NULL PRIMARY KEY,
  deployment_id VARCHAR(128) NOT NULL,
  owner_id VARCHAR(128) NOT NULL,
  project_id VARCHAR(128) NOT NULL,
  level ENUM('info','warning','error') NOT NULL DEFAULT 'info',
  message VARCHAR(1000) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_deployment_logs_owner_deployment_created (owner_id, deployment_id, created_at),
  CONSTRAINT fk_deployment_logs_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
