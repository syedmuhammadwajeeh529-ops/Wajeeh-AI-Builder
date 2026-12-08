ALTER TABLE auth_mfa_factors
  ADD COLUMN pending_secret_ciphertext TEXT NULL AFTER secret_ciphertext,
  ADD COLUMN last_used_step BIGINT UNSIGNED NULL AFTER pending_secret_ciphertext;

CREATE TABLE auth_mfa_challenges (
  id CHAR(36) NOT NULL,
  user_id VARCHAR(128) NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  consumed_at DATETIME(3) NULL,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_auth_mfa_challenges_token_hash (token_hash),
  KEY idx_auth_mfa_challenges_user_expiry (user_id, expires_at),
  CONSTRAINT fk_auth_mfa_challenges_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
