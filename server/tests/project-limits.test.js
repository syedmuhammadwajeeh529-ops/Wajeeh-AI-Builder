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

  const [projectRows] = await pool.execute(
    "SELECT id FROM app_records WHERE entity = 'Project' AND owner_id = ? LIMIT 1",
    [userId],
  );
  await pool.execute(
    "UPDATE app_records SET data = JSON_SET(data, '$.status', 'generating') WHERE entity = 'Project' AND id = ? AND owner_id = ?",
    [projectRows[0].id, userId],
  );
  const generation = await pool.getConnection();
  try {
    await generation.beginTransaction();
    await assert.rejects(
      assertActiveProjectQuota(generation, userId),
      (error) => error.code === "GENERATION_ALREADY_RUNNING" && error.details.limit === 1,
    );
    await generation.rollback();
  } finally {
    generation.release();
  }
  await pool.execute(
    "UPDATE app_records SET data = JSON_SET(data, '$.status', 'generated') WHERE entity = 'Project' AND id = ? AND owner_id = ?",
    [projectRows[0].id, userId],
  );
});
