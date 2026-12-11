-- Remove the final legacy Base44 identifier from the first-party users table.
-- Keep the original migration immutable because it may already be recorded as applied.
ALTER TABLE users
  DROP INDEX uq_users_legacy_base44_id,
  DROP COLUMN legacy_base44_id;
