import assert from "node:assert/strict";
import test from "node:test";
import { closeDatabasePool, getDatabasePool } from "../db.js";

test("MySQL migrations create the first-party application and authentication schema", async (t) => {
  const pool = getDatabasePool();
  t.after(async () => closeDatabasePool());

  const [rows] = await pool.query(
    "SELECT TABLE_NAME FROM information_schema.tables WHERE table_schema = DATABASE()",
  );
  const tables = new Set(rows.map((row) => row.TABLE_NAME));
  for (const table of [
    "schema_migrations",
    "app_records",
    "app_migrations",
    "users",
    "auth_sessions",
    "auth_tokens",
    "auth_mfa_factors",
    "auth_trusted_devices",
    "auth_oauth_accounts",
    "auth_oauth_states",
  ]) {
    assert.ok(tables.has(table), `Expected MySQL table ${table} to exist`);
  }

  const [legacyColumns] = await pool.query(
    "SELECT COLUMN_NAME FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'legacy_base44_id'",
  );
  assert.equal(legacyColumns.length, 0, "The first-party users table must not retain a Base44-specific identifier");
  const [freePlans] = await pool.query(
    "SELECT monthly_message_credits, daily_message_limit, monthly_integration_credits FROM subscription_plans WHERE code = 'free' LIMIT 1",
  );
  assert.equal(freePlans.length, 1, "The Free plan must exist");
  assert.equal(Number(freePlans[0].monthly_message_credits), 625);
  assert.equal(Number(freePlans[0].daily_message_limit), 25);
  assert.equal(Number(freePlans[0].monthly_integration_credits), 400);

});
