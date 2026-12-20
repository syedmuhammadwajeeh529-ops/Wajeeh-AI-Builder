import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { closeDatabasePool, getDatabasePool } from "../db.js";

test("MySQL migrations create the application and authentication schema", async (t) => {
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
});

test("ProjectFile paths have a database-enforced per-owner, per-project unique key", async (t) => {
  const pool = getDatabasePool();
  t.after(async () => closeDatabasePool());

  const [rows] = await pool.execute(
    "SELECT INDEX_NAME, NON_UNIQUE FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'app_records' AND INDEX_NAME = 'uq_project_file_owner_path'",
  );
  assert.equal(rows.length, 3, "Expected the unique key to contain owner, project, and normalized path columns");
  assert.ok(rows.every((row) => Number(row.NON_UNIQUE) === 0), "Expected a unique database index");
});

test("MySQL rejects case-insensitive duplicate ProjectFile paths", async (t) => {
  const pool = getDatabasePool();
  const ownerId = randomUUID();
  const projectId = randomUUID();
  const firstFileId = randomUUID();
  const secondFileId = randomUUID();

  t.after(async () => {
    await pool.execute(
      "DELETE FROM app_records WHERE owner_id = ? AND id IN (?, ?)",
      [ownerId, firstFileId, secondFileId],
    );
    await closeDatabasePool();
  });

  await pool.execute(
    "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'ProjectFile', ?, ?, CAST(? AS JSON))",
    [firstFileId, ownerId, projectId, JSON.stringify({ path: "src/Main.js", content: "" })],
  );

  await assert.rejects(
    pool.execute(
      "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'ProjectFile', ?, ?, CAST(? AS JSON))",
      [secondFileId, ownerId, projectId, JSON.stringify({ path: "SRC/main.JS", content: "" })],
    ),
    (error) => error.code === "ER_DUP_ENTRY",
  );
});

test("Free plan limits match the confirmed product allowances", async (t) => {
  const pool = getDatabasePool();
  t.after(async () => closeDatabasePool());

  const [rows] = await pool.execute(
    "SELECT daily_message_limit, monthly_message_credits, monthly_integration_credits, monthly_zip_downloads, active_project_limit, simultaneous_generations FROM subscription_plans WHERE code = 'free' LIMIT 1",
  );
  assert.equal(rows.length, 1, "Expected the Free subscription plan to exist");
  assert.equal(Number(rows[0].daily_message_limit), 25);
  assert.equal(Number(rows[0].monthly_message_credits), 625);
  assert.equal(Number(rows[0].monthly_integration_credits), 400);
  assert.equal(Number(rows[0].monthly_zip_downloads), 50);
  assert.equal(Number(rows[0].active_project_limit), 25);
  assert.equal(Number(rows[0].simultaneous_generations), 1);
});
