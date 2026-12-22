-- Fractional, token-priced message credits. Integration grants remain whole-number
-- values and their allowance/consumption logic is unchanged.
ALTER TABLE subscription_plans
  MODIFY monthly_message_credits DECIMAL(14,1) UNSIGNED NOT NULL DEFAULT 0,
  MODIFY daily_message_limit DECIMAL(14,1) UNSIGNED NOT NULL DEFAULT 0;

ALTER TABLE user_credit_periods
  DROP CHECK chk_user_credit_periods_usage,
  MODIFY granted_credits DECIMAL(14,1) UNSIGNED NOT NULL,
  MODIFY used_credits DECIMAL(14,1) NOT NULL DEFAULT 0;

ALTER TABLE credit_ledger
  DROP CHECK chk_credit_ledger_nonzero_amount,
  MODIFY entry_type ENUM('grant', 'consume', 'refund', 'adjustment', 'expire', 'session') NOT NULL,
  MODIFY amount DECIMAL(14,1) NOT NULL,
  MODIFY balance_after DECIMAL(14,1) NOT NULL;

ALTER TABLE daily_message_usage
  MODIFY messages_used DECIMAL(14,1) UNSIGNED NOT NULL DEFAULT 0;
