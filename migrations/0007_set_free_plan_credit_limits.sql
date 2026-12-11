-- Align the first-party Free plan with the confirmed Wajeeh AI Builder limits.
-- Message credits and integration credits are separate balances.
UPDATE subscription_plans
SET
  monthly_message_credits = 625,
  daily_message_limit = 25,
  monthly_integration_credits = 400,
  updated_at = CURRENT_TIMESTAMP(3)
WHERE code = 'free';
