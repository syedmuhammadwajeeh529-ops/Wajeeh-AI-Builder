import { randomUUID } from "node:crypto";

const PRICE_ENV = Object.freeze({
  plus: "STRIPE_PRICE_PLUS_MONTHLY",
  pro: "STRIPE_PRICE_PRO_MONTHLY",
});
const ENTITLED_STATUSES = new Set(["active", "trialing"]);

function toMysqlDate(timestamp) {
  if (!Number.isSafeInteger(Number(timestamp)) || Number(timestamp) <= 0) return null;
  return new Date(Number(timestamp) * 1000).toISOString().slice(0, 19).replace("T", " ");
}

function resolvePlan(subscription, env) {
  const metadataPlan = String(subscription?.metadata?.plan_code || "").trim().toLowerCase();
  const priceId = subscription?.items?.data?.[0]?.price?.id;
  if (!Object.hasOwn(PRICE_ENV, metadataPlan) || !priceId || env[PRICE_ENV[metadataPlan]] !== priceId) {
    const error = new Error("Stripe subscription does not match a configured paid plan.");
    error.code = "BILLING_SUBSCRIPTION_PLAN_MISMATCH";
    error.status = 400;
    throw error;
  }
  return metadataPlan;
}

export async function syncStripeSubscription(connection, subscription, { env = process.env } = {}) {
  if (!subscription || typeof subscription.id !== "string" || !subscription.id.startsWith("sub_")) {
    const error = new Error("Stripe subscription payload is invalid.");
    error.code = "BILLING_SUBSCRIPTION_INVALID";
    error.status = 400;
    throw error;
  }
  const userId = String(subscription.metadata?.user_id || "").trim();
  const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer?.id;
  if (!userId || !customerId) {
    const error = new Error("Stripe subscription is missing its account association.");
    error.code = "BILLING_SUBSCRIPTION_USER_MISSING";
    error.status = 400;
    throw error;
  }

  const planCode = resolvePlan(subscription, env);
  const stripeStatus = String(subscription.status || "").toLowerCase();
  const status = ENTITLED_STATUSES.has(stripeStatus)
    ? "active"
    : stripeStatus === "canceled" ? "cancelled" : "expired";
  const startsAt = toMysqlDate(subscription.start_date) || toMysqlDate(subscription.created) || new Date();
  const endsAt = toMysqlDate(subscription.current_period_end);
  const [users] = await connection.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", [userId]);
  if (!users.length) {
    const error = new Error("The Stripe subscription account does not exist.");
    error.code = "BILLING_SUBSCRIPTION_USER_NOT_FOUND";
    error.status = 400;
    throw error;
  }
  const [plans] = await connection.execute(
    "SELECT id FROM subscription_plans WHERE code = ? AND is_active = TRUE LIMIT 1",
    [planCode],
  );
  if (!plans.length) {
    const error = new Error("The configured subscription plan is unavailable.");
    error.code = "BILLING_SUBSCRIPTION_PLAN_UNAVAILABLE";
    error.status = 503;
    throw error;
  }

  await connection.execute(
    `INSERT INTO user_subscriptions
       (id, user_id, plan_id, status, starts_at, ends_at, stripe_customer_id,
        stripe_subscription_id, stripe_status, cancel_at_period_end)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       user_id = VALUES(user_id),
       plan_id = VALUES(plan_id),
       status = VALUES(status),
       starts_at = VALUES(starts_at),
       ends_at = VALUES(ends_at),
       stripe_customer_id = VALUES(stripe_customer_id),
       stripe_status = VALUES(stripe_status),
       cancel_at_period_end = VALUES(cancel_at_period_end)`,
    [randomUUID(), userId, plans[0].id, status, startsAt, endsAt, customerId,
      subscription.id, stripeStatus, subscription.cancel_at_period_end ? 1 : 0],
  );

  if (!ENTITLED_STATUSES.has(stripeStatus)) {
    await connection.execute(
      `INSERT INTO user_subscriptions (id, user_id, plan_id, status, starts_at)
       SELECT ?, ?, p.id, 'active', UTC_TIMESTAMP(3)
       FROM subscription_plans p
       WHERE p.code = 'free' AND p.is_active = TRUE
         AND NOT EXISTS (
           SELECT 1 FROM user_subscriptions s
           WHERE s.user_id = ? AND s.status = 'active'
             AND s.starts_at <= UTC_TIMESTAMP(3)
             AND (s.ends_at IS NULL OR s.ends_at > UTC_TIMESTAMP(3))
         )`,
      [randomUUID(), userId, userId],
    );
  }
  return { userId, planCode, status, stripeStatus, subscriptionId: subscription.id };
}
