-- Update the Free plan limits without rewriting an already-applied migration.
-- Runtime enforcement for ZIP downloads is added separately in the billing service.

ALTER TABLE subscription_plans
  ADD COLUMN IF NOT EXISTS monthly_zip_downloads INT UNSIGNED NOT NULL DEFAULT 50
  AFTER monthly_integration_credits;

UPDATE subscription_plans
SET
  monthly_message_credits = 10000,
  daily_message_limit = 625,
  monthly_integration_credits = 10000,
  monthly_zip_downloads = 50,
  updated_at = CURRENT_TIMESTAMP(3)
WHERE code = 'free';
