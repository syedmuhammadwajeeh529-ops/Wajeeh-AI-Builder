ALTER TABLE subscription_plans
  ADD COLUMN simultaneous_generations INT UNSIGNED NOT NULL DEFAULT 1
  AFTER active_project_limit;

UPDATE subscription_plans
SET simultaneous_generations = 1, updated_at = CURRENT_TIMESTAMP(3)
WHERE code = 'free';
