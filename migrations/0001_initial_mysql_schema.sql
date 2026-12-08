CREATE TABLE IF NOT EXISTS app_records (
  id VARCHAR(128) NOT NULL,
  entity VARCHAR(64) NOT NULL,
  owner_id VARCHAR(128) NOT NULL,
  project_id VARCHAR(128) NULL,
  data JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (entity, id),
  KEY idx_owner_entity_updated (owner_id, entity, updated_at, id),
  KEY idx_project_entity_updated (project_id, entity, updated_at, id),
  KEY idx_entity_created (entity, created_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS app_migrations (
  user_id VARCHAR(128) NOT NULL,
  migration_key VARCHAR(128) NOT NULL,
  completed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, migration_key),
  KEY idx_app_migrations_completed (completed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
