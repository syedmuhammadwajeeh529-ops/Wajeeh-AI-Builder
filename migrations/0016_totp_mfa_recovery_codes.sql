ALTER TABLE auth_mfa_factors
  ADD COLUMN secret_nonce VARBINARY(12) NULL AFTER secret_ciphertext,
  ADD COLUMN secret_auth_tag VARBINARY(16) NULL AFTER secret_nonce,
  ADD COLUMN key_version SMALLINT UNSIGNED NOT NULL DEFAULT 1 AFTER secret_auth_tag,
  ADD COLUMN last_used_step BIGINT NULL AFTER verified_at;

CREATE TABLE IF NOT EXISTS auth_mfa_recovery_codes (
  id CHAR(36) NOT NULL,
  user_id VARCHAR(128) NOT NULL,
  code_hash CHAR(64) NOT NULL,
  used_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_auth_mfa_recovery_hash (user_id, code_hash),
  KEY idx_auth_mfa_recovery_user_used (user_id, used_at),
  CONSTRAINT fk_auth_mfa_recovery_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
