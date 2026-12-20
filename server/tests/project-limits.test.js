import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import { assertActiveProjectQuota } from "../projectLimits.js";

test("Free plan allows 25 active projects and deleting one frees a slot", async (t) => {
  const pool = getDatabasePool();
  const userId = randomUUID();
  const email = `project-limit-${userId}@example.invalid`;
  await pool.execute(
    "INSERT INTO users (id, email, email_normalized, status) VALUES (?, ?, ?, 'active')",
    [userId, email, email],
  );
  t.after(async () => {
    await pool.execute("DELETE FROM app_records WHERE owner_id = ?", [userId]);
    await pool.execute("DELETE FROM users WHERE id = ?", [userId]);
    await closeDatabasePool();
  });

  for (let index = 0; index < 25; index += 1) {
    await pool.execute(
      "INSERT INTO app_records (id, entity, owner_id, data) VALUES (?, 'Project', ?, CAST(? AS JSON))",
      [randomUUID(), userId, JSON.stringify({ name: `Project ${index + 1}`, status: "generated" })],
    );
  }

  const blocked = await pool.getConnection();
  try {
    await blocked.beginTransaction();
    await assert.rejects(
      assertActiveProjectQuota(blocked, userId),
      (error) => error.code === "ACTIVE_PROJECT_LIMIT_REACHED" && error.details.limit === 25 && error.details.active === 25,
    );
    await blocked.rollback();
  } finally {
    blocked.release();
  }

  await pool.execute(
    "DELETE FROM app_records WHERE entity = 'Project' AND owner_id = ? ORDER BY created_at LIMIT 1",
    [userId],
  );
  const allowed = await pool.getConnection();
  try {
    await allowed.beginTransaction();
    const quota = await assertActiveProjectQuota(allowed, userId);
    assert.deepEqual(quota, { limit: 25, active: 24, available: 1 });
    await allowed.commit();
  } catch (error) {
    await allowed.rollback();
    throw error;
  } finally {
    allowed.release();
  }
});
