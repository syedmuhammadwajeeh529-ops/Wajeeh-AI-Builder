-- Correct the Free plan limits to the latest product decisions.
-- Keep 0005 and 0006 immutable because they may already have been applied.

UPDATE subscription_plans
SET
  daily_message_limit = 25,
  monthly_message_credits = 625,
  monthly_integration_credits = 400,
  monthly_zip_downloads = 50,
  updated_at = CURRENT_TIMESTAMP(3)
WHERE code = 'free';
