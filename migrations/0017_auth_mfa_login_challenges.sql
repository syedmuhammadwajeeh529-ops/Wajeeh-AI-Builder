CREATE TABLE IF NOT EXISTS auth_mfa_login_challenges (
  id CHAR(36) NOT NULL,
  user_id VARCHAR(128) NOT NULL,
  challenge_hash CHAR(64) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  consumed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_auth_mfa_login_challenge_hash (challenge_hash),
  KEY idx_auth_mfa_login_challenge_user_expiry (user_id, expires_at),
  CONSTRAINT fk_auth_mfa_login_challenge_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
