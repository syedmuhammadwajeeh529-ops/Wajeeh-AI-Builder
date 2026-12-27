CREATE TABLE IF NOT EXISTS user_uploads (
  id CHAR(36) NOT NULL,
  owner_id VARCHAR(128) NOT NULL,
  project_id VARCHAR(128) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(127) NOT NULL DEFAULT 'application/octet-stream',
  byte_size BIGINT UNSIGNED NOT NULL,
  content LONGBLOB NOT NULL,
  text_content LONGTEXT NULL,
  text_truncated BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_user_uploads_project_owner_created (project_id, owner_id, created_at),
  KEY idx_user_uploads_owner_created (owner_id, created_at),
  CONSTRAINT fk_user_uploads_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
