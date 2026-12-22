-- Account-wide monthly source export usage, independent of project count.
CREATE TABLE IF NOT EXISTS monthly_project_exports (
  user_id VARCHAR(128) NOT NULL,
  period_start DATE NOT NULL,
  exports_used INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, period_start),
  CONSTRAINT fk_monthly_project_exports_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
