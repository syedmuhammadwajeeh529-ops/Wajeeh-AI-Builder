import { randomUUID } from "node:crypto";
import { getDatabasePool } from "../db.js";
import { getUtcCreditPeriods, creditError } from "./credits.js";
import { getIntegrationCreditCost, getIntegrationCreditPricing } from "./integration-pricing.js";

export { getIntegrationCreditCost, getIntegrationCreditPricing };

export async function consumeIntegrationCredit(userId, operation, idempotencyKey, metadata = {}, now = new Date()) {
  const ownerId = String(userId);
  const key = String(idempotencyKey || "").trim();
  if (!key || key.length > 128) {
    throw creditError("INVALID_USAGE_KEY", "A valid idempotency key is required for integration actions.", 400);
  }
  const cost = getIntegrationCreditCost(operation);
  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", [ownerId]);

    const [existing] = await connection.execute(
      "SELECT credit_type, entry_type, amount FROM credit_ledger WHERE user_id = ? AND idempotency_key = ? LIMIT 1 FOR UPDATE",
      [ownerId, key],
    );
    if (existing.length) {
      if (existing[0].credit_type !== "integration" || existing[0].entry_type !== "consume") {
        throw creditError("USAGE_KEY_ALREADY_FINALIZED", "This usage key has already been used for another action.", 409);
      }
      await connection.commit();
      return { charged: false, duplicate: true, credits: Number(existing[0].amount) };
    }

    let [plans] = await connection.execute(
      `SELECT p.id, p.monthly_integration_credits
       FROM user_subscriptions s
       INNER JOIN subscription_plans p ON p.id = s.plan_id
       WHERE s.user_id = ? AND s.status = 'active'
         AND s.starts_at <= ? AND (s.ends_at IS NULL OR s.ends_at > ?)
         AND p.is_active = TRUE
       ORDER BY s.starts_at DESC LIMIT 1 FOR UPDATE`,
      [ownerId, now, now],
    );
    if (!plans.length) {
      await connection.execute(
        `INSERT INTO user_subscriptions (id, user_id, plan_id, status, starts_at)
         SELECT ?, ?, p.id, 'active', ?
         FROM subscription_plans p
         WHERE p.code = 'free' AND p.is_active = TRUE
           AND NOT EXISTS (
             SELECT 1 FROM user_subscriptions s
             WHERE s.user_id = ? AND s.status = 'active'
               AND s.starts_at <= ? AND (s.ends_at IS NULL OR s.ends_at > ?)
           )`,
        [randomUUID(), ownerId, now, ownerId, now, now],
      );
      [plans] = await connection.execute(
        `SELECT p.id, p.monthly_integration_credits
         FROM user_subscriptions s
         INNER JOIN subscription_plans p ON p.id = s.plan_id
         WHERE s.user_id = ? AND s.status = 'active'
           AND s.starts_at <= ? AND (s.ends_at IS NULL OR s.ends_at > ?)
           AND p.is_active = TRUE
         ORDER BY s.starts_at DESC LIMIT 1 FOR UPDATE`,
        [ownerId, now, now],
      );
    }
    if (!plans.length) throw creditError("SUBSCRIPTION_UNAVAILABLE", "No active subscription is available for this account.", 403);

    const periods = getUtcCreditPeriods(now);
    const granted = Number(plans[0].monthly_integration_credits);
    await connection.execute(
      `INSERT INTO user_credit_periods
       (user_id, credit_type, period_start, period_end, granted_credits, used_credits)
       VALUES (?, 'integration', ?, ?, ?, 0)
       ON DUPLICATE KEY UPDATE granted_credits = GREATEST(used_credits, VALUES(granted_credits)),
         period_end = VALUES(period_end)`,
      [ownerId, periods.periodStart, periods.periodEnd, granted],
    );
    const [balances] = await connection.execute(
      `SELECT granted_credits, used_credits FROM user_credit_periods
       WHERE user_id = ? AND credit_type = 'integration' AND period_start = ? FOR UPDATE`,
      [ownerId, periods.periodStart],
    );
    const balance = balances[0];
    const remaining = Number(balance.granted_credits) - Number(balance.used_credits);
    if (remaining + 1e-9 < cost) {
      throw creditError("INTEGRATION_CREDITS_EXHAUSTED", "You don't have enough integration credits for this action.", 429);
    }

    const usedAfter = Math.round((Number(balance.used_credits) + cost) * 100) / 100;
    const remainingAfter = Math.round((Number(balance.granted_credits) - usedAfter) * 100) / 100;
    await connection.execute(
      `UPDATE user_credit_periods SET used_credits = ?
       WHERE user_id = ? AND credit_type = 'integration' AND period_start = ?`,
      [usedAfter, ownerId, periods.periodStart],
    );
    await connection.execute(
      `INSERT INTO credit_ledger
       (id, user_id, credit_type, period_start, entry_type, amount, balance_after,
        idempotency_key, reference_type, reference_id, metadata)
       VALUES (?, ?, 'integration', ?, 'consume', ?, ?, ?, 'integration_action', ?, CAST(? AS JSON))`,
      [randomUUID(), ownerId, periods.periodStart, cost, remainingAfter, key, operation,
        JSON.stringify({ operation, ...metadata, charged_credits: cost })],
    );
    await connection.commit();
    return { charged: true, duplicate: false, credits: cost, remaining: remainingAfter };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
