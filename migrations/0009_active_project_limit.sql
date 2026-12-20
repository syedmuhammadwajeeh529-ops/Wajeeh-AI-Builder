ALTER TABLE subscription_plans
  ADD COLUMN active_project_limit INT UNSIGNED NOT NULL DEFAULT 25
  AFTER monthly_zip_downloads;

UPDATE subscription_plans
SET active_project_limit = 25, updated_at = CURRENT_TIMESTAMP(3)
WHERE code = 'free';
