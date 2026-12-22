CREATE TABLE IF NOT EXISTS project_entity_definitions (
  project_id VARCHAR(128) NOT NULL,
  owner_id VARCHAR(128) NOT NULL,
  name VARCHAR(64) NOT NULL,
  definition JSON NOT NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (project_id, name),
  KEY idx_entity_owner_project (owner_id, project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
