import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import { exportPeriod, exportUsage } from "../routes/exports.js";

test("free source exports are account-wide and enforced atomically", async (t) => {
  const pool = getDatabasePool();
  const userId = randomUUID();
  const projectId = randomUUID();
  const email = `exports-${userId}@example.test`;

  await pool.execute(
    "INSERT INTO users (id, email, email_normalized, status) VALUES (?, ?, ?, 'active')",
    [userId, email, email],
  );
  await pool.execute(
    "INSERT INTO app_records (id, entity, owner_id, data) VALUES (?, 'Project', ?, CAST(? AS JSON))",
    [projectId, userId, JSON.stringify({ name: "Export test project" })],
  );

  t.after(async () => {
    await pool.execute("DELETE FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ?", [projectId, userId]);
    await pool.execute("DELETE FROM users WHERE id = ?", [userId]);
    await closeDatabasePool();
  });

  const initial = await exportUsage(userId);
  assert.equal(initial.limit, 50);
  assert.equal(initial.used, 0);
  assert.equal(initial.remaining, 50);

  const period = exportPeriod();
  await pool.execute(
    "UPDATE monthly_project_exports SET exports_used = 49 WHERE user_id = ? AND period_start = ?",
    [userId, period.start],
  );

  await assert.rejects(exportUsage(userId, randomUUID()), { status: 404 });
  const afterMissingProject = await exportUsage(userId);
  assert.equal(afterMissingProject.used, 49);

  const attempts = await Promise.allSettled([
    exportUsage(userId, projectId),
    exportUsage(userId, projectId),
  ]);
  assert.equal(attempts.filter((result) => result.status === "fulfilled").length, 1);
  const rejected = attempts.find((result) => result.status === "rejected");
  assert.equal(rejected.reason.code, "EXPORT_LIMIT");

  const finalUsage = await exportUsage(userId);
  assert.equal(finalUsage.used, 50);
  assert.equal(finalUsage.remaining, 0);
});
