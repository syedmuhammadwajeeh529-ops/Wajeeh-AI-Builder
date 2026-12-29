import assert from "node:assert/strict";
import test from "node:test";
import { syncStripeSubscription } from "../billing/subscriptions.js";

const env = {
  STRIPE_PRICE_PLUS_MONTHLY: "price_plus123",
  STRIPE_PRICE_PRO_MONTHLY: "price_pro123",
};

function createConnection({ userExists = true, planExists = true } = {}) {
  const calls = [];
  return {
    calls,
    async execute(sql, params = []) {
      calls.push({ sql, params });
      if (sql.startsWith("SELECT id FROM users")) return [userExists ? [{ id: "user-1" }] : []];
      if (sql.startsWith("SELECT id FROM subscription_plans")) return [planExists ? [{ id: 2 }] : []];
      return [{ affectedRows: 1 }];
    },
  };
}

const subscription = {
  id: "sub_123",
  customer: "cus_123",
  status: "active",
  created: 1760000000,
  start_date: 1760000000,
  current_period_end: 1762592000,
  cancel_at_period_end: false,
  metadata: { user_id: "user-1", plan_code: "plus" },
  items: { data: [{ price: { id: "price_plus123" } }] },
};

test("syncs an active Stripe subscription to the matching user's paid entitlement", async () => {
  const connection = createConnection();
  const result = await syncStripeSubscription(connection, subscription, { env });
  assert.deepEqual(result, {
    userId: "user-1",
    planCode: "plus",
    status: "active",
    stripeStatus: "active",
    subscriptionId: "sub_123",
  });
  const upsert = connection.calls.find(({ sql }) => sql.includes("INSERT INTO user_subscriptions"));
  assert.ok(upsert);
  assert.equal(upsert.params[1], "user-1");
  assert.equal(upsert.params[2], 2);
  assert.equal(upsert.params[3], "active");
  assert.equal(upsert.params[7], "sub_123");
});

test("revokes paid entitlement for canceled subscriptions and provisions Free", async () => {
  const connection = createConnection();
  const result = await syncStripeSubscription(connection, {
    ...subscription, status: "canceled", cancel_at_period_end: true,
  }, { env });
  assert.equal(result.status, "cancelled");
  assert.equal(connection.calls.some(({ sql }) => sql.includes("p.code = 'free'")), true);
});

test("does not grant paid entitlement for delinquent subscriptions", async () => {
  const connection = createConnection();
  const result = await syncStripeSubscription(connection, { ...subscription, status: "past_due" }, { env });
  assert.equal(result.status, "expired");
  assert.equal(connection.calls.some(({ sql }) => sql.includes("p.code = 'free'")), true);
});

test("rejects unknown, mismatched, and unlinked subscriptions", async () => {
  await assert.rejects(
    syncStripeSubscription(createConnection(), { ...subscription, metadata: { user_id: "user-1", plan_code: "enterprise" } }, { env }),
    { code: "BILLING_SUBSCRIPTION_PLAN_MISMATCH" },
  );
  await assert.rejects(
    syncStripeSubscription(createConnection(), { ...subscription, items: { data: [{ price: { id: "price_other" } }] } }, { env }),
    { code: "BILLING_SUBSCRIPTION_PLAN_MISMATCH" },
  );
  await assert.rejects(
    syncStripeSubscription(createConnection(), { ...subscription, metadata: { plan_code: "plus" } }, { env }),
    { code: "BILLING_SUBSCRIPTION_USER_MISSING" },
  );
});

test("rejects missing users and unavailable plan records without granting access", async () => {
  await assert.rejects(syncStripeSubscription(createConnection({ userExists: false }), subscription, { env }),
    { code: "BILLING_SUBSCRIPTION_USER_NOT_FOUND" });
  await assert.rejects(syncStripeSubscription(createConnection({ planExists: false }), subscription, { env }),
    { code: "BILLING_SUBSCRIPTION_PLAN_UNAVAILABLE" });
});
