import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import {
  claimGenerationFileBatch,
  consumeMessageCredit,
  getUsageHistory,
  getUsageSnapshot,
  refundMessageCredit,
  setGenerationAllowance,
} from "../billing/credits.js";

test("credit usage is provisioned, idempotent, bounded, and refundable", async (t) => {
  const pool = getDatabasePool();
  const userId = randomUUID();
  const email = `credits-${userId}@example.test`;

  await pool.execute(
    "INSERT INTO users (id, email, email_normalized, status) VALUES (?, ?, ?, 'active')",
    [userId, email, email],
  );

  t.after(async () => {
    await pool.execute("DELETE FROM users WHERE id = ?", [userId]);
    await closeDatabasePool();
  });

  const initial = await getUsageSnapshot(userId);
  assert.equal(initial.plan.code, "free");
  assert.equal(initial.messages.granted, 125);
  assert.equal(initial.messages.daily_limit, 25);
  assert.equal(initial.integrations.granted, 500);

  const usageKey = randomUUID();
  const results = await Promise.all([
    consumeMessageCredit(userId, usageKey, { operation: "/plan" }),
    consumeMessageCredit(userId, usageKey, { operation: "/plan" }),
  ]);
  assert.equal(results.filter((result) => result.charged).length, 1);

  const afterCharge = await getUsageSnapshot(userId);
  assert.equal(afterCharge.messages.used, 1);
  assert.equal(afterCharge.messages.used_today, 1);

  await setGenerationAllowance(userId, usageKey, ["src/App.jsx"]);
  await claimGenerationFileBatch(userId, usageKey, ["src/App.jsx"]);
  await claimGenerationFileBatch(userId, usageKey, ["src/App.jsx"]);
  await claimGenerationFileBatch(userId, usageKey, ["src/App.jsx"]);
  await assert.rejects(
    claimGenerationFileBatch(userId, usageKey, ["src/App.jsx"]),
    { code: "GENERATION_USAGE_SESSION_EXPIRED" },
  );
  await assert.rejects(
    claimGenerationFileBatch(userId, usageKey, ["package.json"]),
    { code: "GENERATION_USAGE_SESSION_EXPIRED" },
  );

  assert.equal(await refundMessageCredit(userId, usageKey), true);
  const afterRefund = await getUsageSnapshot(userId);
  assert.equal(afterRefund.messages.used, 0);
  assert.equal(afterRefund.messages.used_today, 0);

  const history = await getUsageHistory(userId, 10);
  assert.ok(history.some((entry) => entry.entry_type === "consume"));
  assert.ok(history.some((entry) => entry.entry_type === "refund"));
});
