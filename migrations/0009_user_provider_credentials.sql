CREATE TABLE IF NOT EXISTS user_provider_credentials (
  owner_id VARCHAR(128) NOT NULL,
  provider_key VARCHAR(60) NOT NULL,
  nonce BINARY(12) NOT NULL,
  ciphertext VARBINARY(4096) NOT NULL,
  auth_tag BINARY(16) NOT NULL,
  key_version SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (owner_id, provider_key),
  KEY idx_user_provider_credentials_updated (owner_id, updated_at),
  CONSTRAINT fk_user_provider_credentials_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
