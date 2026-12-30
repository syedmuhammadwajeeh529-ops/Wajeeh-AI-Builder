-- Integration actions use fractional credits (for example 0.1, 0.5, or 1.5).
ALTER TABLE user_credit_periods
  MODIFY granted_credits DECIMAL(12,2) UNSIGNED NOT NULL,
  MODIFY used_credits DECIMAL(12,2) UNSIGNED NOT NULL DEFAULT 0;

ALTER TABLE daily_message_usage
  MODIFY messages_used DECIMAL(12,2) UNSIGNED NOT NULL DEFAULT 0;

ALTER TABLE credit_ledger
  MODIFY amount DECIMAL(12,2) NOT NULL,
  MODIFY balance_after DECIMAL(12,2) UNSIGNED NOT NULL;
