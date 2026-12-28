CREATE TABLE IF NOT EXISTS deployment_profiles (
  id VARCHAR(128) NOT NULL PRIMARY KEY,
  owner_id VARCHAR(128) NOT NULL,
  project_id VARCHAR(128) NOT NULL,
  provider_key VARCHAR(60) NOT NULL,
  name VARCHAR(120) NOT NULL,
  config JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_deployment_profiles_project_owner (project_id, owner_id, updated_at),
  CONSTRAINT fk_deployment_profiles_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS deployments (
  id VARCHAR(128) NOT NULL PRIMARY KEY,
  owner_id VARCHAR(128) NOT NULL,
  project_id VARCHAR(128) NOT NULL,
  profile_id VARCHAR(128) NULL,
  source_version_id VARCHAR(128) NULL,
  status ENUM('draft','queued','building','deploying','ready','failed','cancelled') NOT NULL DEFAULT 'draft',
  provider_key VARCHAR(60) NOT NULL,
  deployment_url VARCHAR(2048) NULL,
  provider_deployment_id VARCHAR(255) NULL,
  error_code VARCHAR(100) NULL,
  error_message VARCHAR(1000) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_deployments_project_owner (project_id, owner_id, created_at),
  KEY idx_deployments_status_updated (status, updated_at),
  CONSTRAINT fk_deployments_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
