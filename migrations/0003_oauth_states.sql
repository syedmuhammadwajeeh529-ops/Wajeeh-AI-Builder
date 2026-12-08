CREATE TABLE IF NOT EXISTS auth_oauth_states (
  state_hash CHAR(64) NOT NULL,
  return_to VARCHAR(2048) NOT NULL DEFAULT '/',
  expires_at DATETIME(3) NOT NULL,
  consumed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (state_hash),
  KEY idx_auth_oauth_states_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
