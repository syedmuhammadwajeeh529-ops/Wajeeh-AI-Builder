CREATE TABLE IF NOT EXISTS github_push_attempts (
  id CHAR(36) NOT NULL PRIMARY KEY,
  owner_id VARCHAR(128) NOT NULL,
  project_id VARCHAR(128) NOT NULL,
  repository_full_name VARCHAR(255) NOT NULL,
  branch_name VARCHAR(255) NOT NULL,
  status ENUM('pending', 'successful', 'failed') NOT NULL DEFAULT 'pending',
  commit_sha CHAR(40) NULL,
  error_code VARCHAR(80) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  completed_at DATETIME(3) NULL,
  KEY idx_github_push_window (owner_id, created_at, status),
  KEY idx_github_push_project (owner_id, project_id, created_at),
  CONSTRAINT fk_github_push_attempts_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
