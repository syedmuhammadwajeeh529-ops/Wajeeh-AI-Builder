import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import {
  approveGenerationPlan,
  claimGenerationFileBatch,
  consumeMessageCredit,
  finalizeMessageUsage,
  getUsageHistory,
  getUsageSnapshot,
  getUtcCreditPeriods,
  recordMessageUsage,
  setGenerationAllowance,
} from "../billing/credits.js";

test("fractional token billing allows an in-flight generation to finish and records overage", async (t) => {
  const pool = getDatabasePool();
  const userId = randomUUID();
  const email = `credits-${userId}@example.test`;
  const originalPricing = process.env.AI_TOKEN_PRICING_JSON;
  process.env.AI_TOKEN_PRICING_JSON = JSON.stringify({
    gemini: { "gemini-3.8-flash": { input: 0.75, output: 3.75 } },
  });

  await pool.execute(
    "INSERT INTO users (id, email, email_normalized, status) VALUES (?, ?, ?, 'active')",
    [userId, email, email],
  );

  t.after(async () => {
    await pool.execute("DELETE FROM users WHERE id = ?", [userId]);
    if (originalPricing === undefined) delete process.env.AI_TOKEN_PRICING_JSON;
    else process.env.AI_TOKEN_PRICING_JSON = originalPricing;
    await closeDatabasePool();
  });

  const initial = await getUsageSnapshot(userId);
  assert.equal(initial.plan.code, "free");
  assert.equal(initial.messages.granted, 125);
  assert.equal(initial.messages.daily_limit, 25);
  assert.equal(initial.integrations.granted, 500);

  const periods = getUtcCreditPeriods();
  await pool.execute(
    "UPDATE user_credit_periods SET used_credits = 124.9 WHERE user_id = ? AND credit_type = 'message' AND period_start = ?",
    [userId, periods.periodStart],
  );
  await pool.execute(
    "UPDATE daily_message_usage SET messages_used = 24.9 WHERE user_id = ? AND usage_date = ?",
    [userId, periods.usageDate],
  );

  const usageKey = randomUUID();
  const results = await Promise.all([
    consumeMessageCredit(userId, usageKey, { operation: "/plan" }),
    consumeMessageCredit(userId, usageKey, { operation: "/plan" }),
  ]);
  assert.equal(results.filter((result) => result.sessionCreated).length, 1);

  const beforeProviderUsage = await getUsageSnapshot(userId);
  assert.equal(beforeProviderUsage.messages.remaining, 0.1);
  assert.equal(beforeProviderUsage.messages.remaining_today, 0.1);

  const planFingerprint = "a".repeat(64);
  const allowance = await setGenerationAllowance(userId, usageKey, ["src/App.jsx"], planFingerprint);
  assert.equal(allowance.maxFileRequests, 6);

  // A checkpoint can be resumed for seven days, but not indefinitely.
  const staleUsageKey = randomUUID();
  await consumeMessageCredit(userId, staleUsageKey, { operation: "/plan" });
  await setGenerationAllowance(userId, staleUsageKey, ["src/Stale.jsx"], "c".repeat(64));
  await approveGenerationPlan(userId, staleUsageKey, "c".repeat(64));
  await assert.rejects(
    claimGenerationFileBatch(userId, staleUsageKey, ["src/Stale.jsx"], new Date(Date.now() + 8 * 24 * 60 * 60 * 1000)),
    { code: "GENERATION_USAGE_SESSION_EXPIRED" },
  );
  await assert.rejects(
    claimGenerationFileBatch(userId, usageKey, ["src/App.jsx"]),
    { code: "GENERATION_USAGE_SESSION_EXPIRED" },
  );
  await assert.rejects(
    approveGenerationPlan(userId, usageKey, "b".repeat(64)),
    { code: "GENERATION_PLAN_APPROVAL_MISMATCH" },
  );
  assert.deepEqual(await approveGenerationPlan(userId, usageKey, planFingerprint), { approved: true });
  assert.deepEqual(await approveGenerationPlan(userId, usageKey, planFingerprint), { approved: true });
  await claimGenerationFileBatch(userId, usageKey, ["src/App.jsx"]);

  const usage = {
    providerKey: "gemini",
    model: "gemini-3.8-flash",
    inputTokens: 1000,
    outputTokens: 1000,
  };
  // Race two retries for the same provider call alongside a distinct batch call.
  // The duplicate must be ignored while the distinct call is added exactly once.
  const [recorded, duplicate, secondCall] = await Promise.all([
    recordMessageUsage(userId, usageKey, usage, "completion-1"),
    recordMessageUsage(userId, usageKey, usage, "completion-1"),
    recordMessageUsage(userId, usageKey, usage, "completion-2"),
  ]);
  assert.equal([recorded, duplicate].filter((result) => result.duplicate).length, 1);
  assert.equal([recorded, duplicate].filter((result) => !result.duplicate).length, 1);
  assert.equal(secondCall.duplicate, undefined);
  assert.equal(secondCall.chargedCredits, 0.9);

  // The task has now overdrawn both balances, but its remaining batches still run.
  // Three original attempts plus three recovery attempts are permitted.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await claimGenerationFileBatch(userId, usageKey, ["src/App.jsx"]);
  }
  await assert.rejects(
    claimGenerationFileBatch(userId, usageKey, ["src/App.jsx"]),
    { code: "GENERATION_USAGE_SESSION_EXPIRED" },
  );

  const afterUsage = await getUsageSnapshot(userId);
  assert.equal(afterUsage.messages.used, 125.8);
  assert.equal(afterUsage.messages.remaining, -0.8);
  assert.equal(afterUsage.messages.used_today, 25.8);
  assert.equal(afterUsage.messages.remaining_today, -0.8);
  assert.equal(afterUsage.integrations.granted, 500);

  await finalizeMessageUsage(userId, usageKey);
  await assert.rejects(
    claimGenerationFileBatch(userId, usageKey, ["src/App.jsx"]),
    { code: "GENERATION_USAGE_SESSION_EXPIRED" },
  );
  await assert.rejects(
    consumeMessageCredit(userId, randomUUID(), { operation: "/modify" }),
    { code: "MESSAGE_CREDITS_EXHAUSTED" },
  );

  const history = await getUsageHistory(userId, 20);
  assert.ok(history.some((entry) => entry.entry_type === "session"));
  assert.ok(history.some((entry) => entry.entry_type === "consume" && entry.amount === 0.5));
});
