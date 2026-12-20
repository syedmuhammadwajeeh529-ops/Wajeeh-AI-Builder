CREATE TABLE IF NOT EXISTS user_zip_download_periods (
  user_id VARCHAR(128) NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  granted_downloads INT UNSIGNED NOT NULL,
  used_downloads INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, period_start),
  KEY idx_user_zip_download_periods_expiry (period_end, user_id),
  CONSTRAINT fk_user_zip_download_periods_user
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT chk_user_zip_download_usage CHECK (used_downloads <= granted_downloads)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS zip_download_ledger (
  id CHAR(36) NOT NULL,
  user_id VARCHAR(128) NOT NULL,
  period_start DATE NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_zip_download_user_key (user_id, idempotency_key),
  KEY idx_zip_download_period (user_id, period_start, created_at),
  CONSTRAINT fk_zip_download_ledger_period
    FOREIGN KEY (user_id, period_start)
    REFERENCES user_zip_download_periods(user_id, period_start)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
