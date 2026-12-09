-- Credit and subscription foundation.
-- Existing users are assigned the Free plan. Runtime services will provision and
-- consume period balances transactionally; this migration does not charge users.

CREATE TABLE IF NOT EXISTS subscription_plans (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(100) NOT NULL,
  monthly_message_credits INT UNSIGNED NOT NULL DEFAULT 0,
  daily_message_limit INT UNSIGNED NOT NULL DEFAULT 0,
  monthly_integration_credits INT UNSIGNED NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_subscription_plans_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO subscription_plans
  (code, name, monthly_message_credits, daily_message_limit, monthly_integration_credits, is_active)
VALUES
  ('free', 'Free', 125, 25, 500, TRUE)
ON DUPLICATE KEY UPDATE
  name = VALUES(name),
  monthly_message_credits = VALUES(monthly_message_credits),
  daily_message_limit = VALUES(daily_message_limit),
  monthly_integration_credits = VALUES(monthly_integration_credits),
  is_active = VALUES(is_active);

CREATE TABLE IF NOT EXISTS user_subscriptions (
  id CHAR(36) NOT NULL,
  user_id VARCHAR(128) NOT NULL,
  plan_id BIGINT UNSIGNED NOT NULL,
  status ENUM('active', 'cancelled', 'expired') NOT NULL DEFAULT 'active',
  starts_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  ends_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_user_subscriptions_user_status (user_id, status, starts_at),
  KEY idx_user_subscriptions_plan (plan_id),
  CONSTRAINT fk_user_subscriptions_user
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_user_subscriptions_plan
    FOREIGN KEY (plan_id) REFERENCES subscription_plans(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Give existing accounts the Free plan if they do not already have an active
-- subscription. This is safe to rerun because the migration runner tracks files.
INSERT INTO user_subscriptions (id, user_id, plan_id, status)
SELECT UUID(), u.id, p.id, 'active'
FROM users u
JOIN subscription_plans p ON p.code = 'free'
WHERE NOT EXISTS (
  SELECT 1
  FROM user_subscriptions s
  WHERE s.user_id = u.id
    AND s.status = 'active'
    AND (s.ends_at IS NULL OR s.ends_at > CURRENT_TIMESTAMP(3))
);

CREATE TABLE IF NOT EXISTS user_credit_periods (
  user_id VARCHAR(128) NOT NULL,
  credit_type ENUM('message', 'integration') NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  granted_credits INT UNSIGNED NOT NULL,
  used_credits INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, credit_type, period_start),
  KEY idx_user_credit_periods_expiry (period_end, user_id),
  CONSTRAINT fk_user_credit_periods_user
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT chk_user_credit_periods_range CHECK (period_end >= period_start),
  CONSTRAINT chk_user_credit_periods_usage CHECK (used_credits <= granted_credits)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS credit_ledger (
  id CHAR(36) NOT NULL,
  user_id VARCHAR(128) NOT NULL,
  credit_type ENUM('message', 'integration') NOT NULL,
  period_start DATE NOT NULL,
  entry_type ENUM('grant', 'consume', 'refund', 'adjustment', 'expire') NOT NULL,
  amount INT NOT NULL,
  balance_after INT UNSIGNED NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  reference_type VARCHAR(64) NULL,
  reference_id VARCHAR(128) NULL,
  metadata JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_credit_ledger_user_idempotency (user_id, idempotency_key),
  KEY idx_credit_ledger_user_created (user_id, created_at),
  KEY idx_credit_ledger_period (user_id, credit_type, period_start, created_at),
  CONSTRAINT fk_credit_ledger_period
    FOREIGN KEY (user_id, credit_type, period_start)
    REFERENCES user_credit_periods(user_id, credit_type, period_start)
    ON DELETE CASCADE,
  CONSTRAINT chk_credit_ledger_nonzero_amount CHECK (amount <> 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS daily_message_usage (
  user_id VARCHAR(128) NOT NULL,
  usage_date DATE NOT NULL,
  messages_used INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, usage_date),
  KEY idx_daily_message_usage_date (usage_date),
  CONSTRAINT fk_daily_message_usage_user
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
