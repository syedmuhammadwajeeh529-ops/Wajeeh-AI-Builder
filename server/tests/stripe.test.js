import assert from "node:assert/strict";
import test from "node:test";
import { readStripeConfig, stripeApiRequest } from "../billing/stripe.js";

test("requires a server-side Stripe secret key", () => {
  assert.throws(
    () => readStripeConfig({}),
    { code: "STRIPE_NOT_CONFIGURED", status: 503 },
  );
});

test("validates Stripe secret and webhook signing key formats", () => {
  assert.throws(
    () => readStripeConfig({ STRIPE_SECRET_KEY: "not-a-key" }),
    { code: "STRIPE_SECRET_KEY_INVALID" },
  );
  assert.throws(
    () => readStripeConfig({
      STRIPE_SECRET_KEY: "sk_test_example123",
      STRIPE_WEBHOOK_SECRET: "not-a-webhook-secret",
    }),
    { code: "STRIPE_WEBHOOK_SECRET_INVALID" },
  );
});

test("detects test and live Stripe mode without exposing credentials", () => {
  assert.deepEqual(
    readStripeConfig({ STRIPE_SECRET_KEY: "sk_test_example123" }),
    { secretKey: "sk_test_example123", webhookSecret: null, mode: "test" },
  );
  assert.equal(
    readStripeConfig({ STRIPE_SECRET_KEY: "sk_live_example123" }).mode,
    "live",
  );
});

test("sends authenticated requests only to the fixed Stripe API origin", async () => {
  let capturedUrl;
  let capturedOptions;
  const result = await stripeApiRequest("v1/customers", {
    method: "POST",
    body: new URLSearchParams({ email: "buyer@example.com" }),
    idempotencyKey: "checkout-test-1",
    env: { STRIPE_SECRET_KEY: "sk_test_example123" },
    fetchImpl: async (url, options) => {
      capturedUrl = String(url);
      capturedOptions = options;
      return Response.json({ id: "cus_test_123" });
    },
  });

  assert.equal(capturedUrl, "https://api.stripe.com/v1/customers");
  assert.equal(capturedOptions.headers.Authorization, "Bearer sk_test_example123");
  assert.equal(capturedOptions.headers["Idempotency-Key"], "checkout-test-1");
  assert.equal(capturedOptions.body, "email=buyer%40example.com");
  assert.deepEqual(result, { id: "cus_test_123" });
});

test("rejects path traversal and non-versioned Stripe paths", async () => {
  await assert.rejects(
    stripeApiRequest("https://attacker.example/collect", {
      env: { STRIPE_SECRET_KEY: "sk_test_example123" },
      fetchImpl: async () => { throw new Error("must not be called"); },
    }),
    { code: "STRIPE_PATH_INVALID" },
  );
  await assert.rejects(
    stripeApiRequest("v1/../secrets", {
      env: { STRIPE_SECRET_KEY: "sk_test_example123" },
      fetchImpl: async () => { throw new Error("must not be called"); },
    }),
    { code: "STRIPE_PATH_INVALID" },
  );
});

test("normalizes Stripe API errors without exposing upstream response details", async () => {
  await assert.rejects(
    stripeApiRequest("v1/checkout/sessions", {
      method: "POST",
      env: { STRIPE_SECRET_KEY: "sk_test_example123" },
      fetchImpl: async () => Response.json({
        error: { code: "card_declined", message: "Sensitive provider detail" },
      }, { status: 402 }),
    }),
    (error) => {
      assert.equal(error.code, "STRIPE_REQUEST_FAILED");
      assert.equal(error.status, 400);
      assert.doesNotMatch(error.message, /Sensitive provider detail|card_declined/);
      return true;
    },
  );
});
