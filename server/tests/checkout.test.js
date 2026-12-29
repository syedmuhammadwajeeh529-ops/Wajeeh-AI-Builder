import assert from "node:assert/strict";
import test from "node:test";
import { buildCheckoutSessionParams, createCheckoutSession } from "../billing/checkout.js";

const env = {
  STRIPE_SECRET_KEY: "sk_test_example123",
  STRIPE_PRICE_PLUS_MONTHLY: "price_plus123",
  STRIPE_PRICE_PRO_MONTHLY: "price_pro123",
  APP_URL: "https://builder.example.com",
};
const user = { id: "user-123", email: "buyer@example.com" };

test("builds a subscription checkout only from a configured paid plan", () => {
  const { params, planCode } = buildCheckoutSessionParams({ user, planCode: "plus", env });
  assert.equal(planCode, "plus");
  assert.equal(params.get("mode"), "subscription");
  assert.equal(params.get("line_items[0][price]"), "price_plus123");
  assert.equal(params.get("line_items[0][quantity]"), "1");
  assert.equal(params.get("customer_email"), user.email);
  assert.equal(params.get("client_reference_id"), user.id);
  assert.equal(params.get("metadata[user_id]"), user.id);
  assert.equal(params.get("metadata[plan_code]"), "plus");
  assert.equal(params.get("subscription_data[metadata][user_id]"), user.id);
  assert.equal(params.get("success_url"), "https://builder.example.com/?billing=success&session_id={CHECKOUT_SESSION_ID}");
  assert.equal(params.get("cancel_url"), "https://builder.example.com/?billing=cancelled");
});

test("rejects free, unknown, and unconfigured plans without contacting Stripe", () => {
  assert.throws(() => buildCheckoutSessionParams({ user, planCode: "free", env }), { code: "BILLING_PLAN_INVALID" });
  assert.throws(() => buildCheckoutSessionParams({ user, planCode: "enterprise", env }), { code: "BILLING_PLAN_INVALID" });
  assert.throws(() => buildCheckoutSessionParams({
    user, planCode: "pro", env: { ...env, STRIPE_PRICE_PRO_MONTHLY: "" },
  }), { code: "BILLING_PRICE_NOT_CONFIGURED" });
});

test("rejects invalid user details and unsafe application return origins", () => {
  assert.throws(() => buildCheckoutSessionParams({ user: { id: "u1", email: "bad" }, planCode: "plus", env }), { code: "BILLING_USER_INVALID" });
  assert.throws(() => buildCheckoutSessionParams({
    user, planCode: "plus", env: { ...env, APP_URL: "http://builder.example.com" },
  }), { code: "BILLING_APP_URL_INVALID" });
  assert.throws(() => buildCheckoutSessionParams({
    user, planCode: "plus", env: { ...env, APP_URL: "https://builder.example.com.evil.test" },
  }), { code: "BILLING_APP_URL_INVALID" });
});

test("creates a checkout session with an idempotency key and returns only the safe redirect details", async () => {
  let captured;
  const result = await createCheckoutSession({
    user,
    planCode: "pro",
    idempotencyKey: "checkout-attempt-123",
    env,
    stripeRequest: async (path, options) => {
      captured = { path, options };
      return { id: "cs_test_123", url: "https://checkout.stripe.com/c/pay/cs_test_123" };
    },
  });
  assert.equal(captured.path, "v1/checkout/sessions");
  assert.equal(captured.options.method, "POST");
  assert.equal(captured.options.idempotencyKey, "checkout-attempt-123");
  assert.equal(captured.options.body.get("line_items[0][price]"), "price_pro123");
  assert.deepEqual(result, {
    id: "cs_test_123",
    url: "https://checkout.stripe.com/c/pay/cs_test_123",
    planCode: "pro",
    mode: "subscription",
  });
});

test("requires a valid idempotency key and rejects unexpected Stripe redirect URLs", async () => {
  await assert.rejects(
    createCheckoutSession({ user, planCode: "plus", idempotencyKey: "short", env }),
    { code: "BILLING_IDEMPOTENCY_KEY_REQUIRED" },
  );
  await assert.rejects(
    createCheckoutSession({
      user, planCode: "plus", idempotencyKey: "checkout-attempt-456", env,
      stripeRequest: async () => ({ id: "cs_test_123", url: "https://attacker.example/collect" }),
    }),
    { code: "BILLING_CHECKOUT_RESPONSE_INVALID" },
  );
});
