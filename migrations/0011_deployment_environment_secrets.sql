CREATE TABLE IF NOT EXISTS deployment_environment_secrets (
  id VARCHAR(128) NOT NULL PRIMARY KEY,
  owner_id VARCHAR(128) NOT NULL,
  project_id VARCHAR(128) NOT NULL,
  secret_name VARCHAR(128) NOT NULL,
  nonce BINARY(12) NOT NULL,
  ciphertext BLOB NOT NULL,
  auth_tag BINARY(16) NOT NULL,
  key_version SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_deployment_environment_secret (owner_id, project_id, secret_name),
  KEY idx_deployment_environment_secrets_project (project_id, owner_id, updated_at),
  CONSTRAINT fk_deployment_environment_secrets_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
