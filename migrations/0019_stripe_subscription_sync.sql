ALTER TABLE user_subscriptions
  ADD COLUMN stripe_customer_id VARCHAR(255) NULL,
  ADD COLUMN stripe_subscription_id VARCHAR(255) NULL,
  ADD COLUMN stripe_status VARCHAR(40) NULL,
  ADD COLUMN cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  ADD UNIQUE KEY uq_user_subscriptions_stripe_subscription (stripe_subscription_id),
  ADD KEY idx_user_subscriptions_stripe_customer (stripe_customer_id);

