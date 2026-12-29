import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { verifyStripeWebhookSignature } from "../billing/webhook.js";

const secret = "whsec_testsecret123";
const now = 1_800_000_000_000;
const event = { id: "evt_test_123", type: "checkout.session.completed", created: 1_800_000_000, livemode: false };
const rawBody = Buffer.from(JSON.stringify(event));

function signatureFor(body = rawBody, timestamp = Math.floor(now / 1000)) {
  const signature = createHmac("sha256", secret)
    .update(Buffer.concat([Buffer.from(`${timestamp}.`), body]))
    .digest("hex");
  return `t=${timestamp},v1=${signature}`;
}

test("accepts a valid Stripe signature and returns the verified event", () => {
  assert.deepEqual(
    verifyStripeWebhookSignature(rawBody, signatureFor(), secret, { now }),
    event,
  );
});

test("rejects missing, malformed, and incorrect signatures", () => {
  assert.throws(() => verifyStripeWebhookSignature(rawBody, "", secret, { now }), { code: "STRIPE_WEBHOOK_SIGNATURE_INVALID" });
  assert.throws(() => verifyStripeWebhookSignature(rawBody, "t=1,v1=bad", secret, { now }), { code: "STRIPE_WEBHOOK_TIMESTAMP_INVALID" });
  assert.throws(() => verifyStripeWebhookSignature(rawBody, "t=1800000000,v1=" + "0".repeat(64), secret, { now }), { code: "STRIPE_WEBHOOK_SIGNATURE_INVALID" });
});

test("rejects stale timestamps to prevent replay outside the tolerance window", () => {
  const stale = Math.floor(now / 1000) - 301;
  assert.throws(
    () => verifyStripeWebhookSignature(rawBody, signatureFor(rawBody, stale), secret, { now }),
    { code: "STRIPE_WEBHOOK_TIMESTAMP_INVALID" },
  );
});

test("rejects tampered payloads and malformed JSON even with a valid signature", () => {
  const changed = Buffer.from(JSON.stringify({ ...event, type: "customer.deleted" }));
  assert.throws(
    () => verifyStripeWebhookSignature(changed, signatureFor(), secret, { now }),
    { code: "STRIPE_WEBHOOK_SIGNATURE_INVALID" },
  );
  const invalidJson = Buffer.from("{");
  assert.throws(
    () => verifyStripeWebhookSignature(invalidJson, signatureFor(invalidJson), secret, { now }),
    { code: "STRIPE_WEBHOOK_PAYLOAD_INVALID" },
  );
});

test("rejects oversized bodies and missing webhook configuration", () => {
  assert.throws(
    () => verifyStripeWebhookSignature(Buffer.alloc(1024 * 1024 + 1), signatureFor(), secret, { now }),
    { code: "STRIPE_WEBHOOK_BODY_INVALID" },
  );
  assert.throws(
    () => verifyStripeWebhookSignature(rawBody, signatureFor(), "", { now }),
    { code: "STRIPE_WEBHOOK_NOT_CONFIGURED" },
  );
});
