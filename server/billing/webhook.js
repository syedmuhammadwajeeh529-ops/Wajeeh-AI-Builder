import { createHmac, timingSafeEqual } from "node:crypto";
import { stripeError } from "./stripe.js";

const DEFAULT_TOLERANCE_SECONDS = 300;

export function verifyStripeWebhookSignature(rawBody, signatureHeader, secret, {
  now = Date.now(),
  toleranceSeconds = DEFAULT_TOLERANCE_SECONDS,
} = {}) {
  if (!Buffer.isBuffer(rawBody) || rawBody.length === 0 || rawBody.length > 1024 * 1024) {
    throw stripeError("STRIPE_WEBHOOK_BODY_INVALID", "The Stripe webhook body is invalid.", 400);
  }
  if (typeof secret !== "string" || !/^whsec_[A-Za-z0-9]+$/.test(secret)) {
    throw stripeError("STRIPE_WEBHOOK_NOT_CONFIGURED", "Stripe webhook verification is not configured.", 503);
  }

  const parts = String(signatureHeader || "").split(",");
  const timestamps = parts.filter((part) => part.startsWith("t=")).map((part) => part.slice(2));
  const signatures = parts.filter((part) => part.startsWith("v1=")).map((part) => part.slice(3));
  if (timestamps.length !== 1 || !/^\d+$/.test(timestamps[0]) || signatures.length === 0) {
    throw stripeError("STRIPE_WEBHOOK_SIGNATURE_INVALID", "The Stripe webhook signature is missing or invalid.", 400);
  }

  const timestamp = Number(timestamps[0]);
  const ageSeconds = Math.abs(Math.floor(now / 1000) - timestamp);
  if (!Number.isSafeInteger(timestamp) || ageSeconds > toleranceSeconds) {
    throw stripeError("STRIPE_WEBHOOK_TIMESTAMP_INVALID", "The Stripe webhook timestamp is outside the allowed tolerance.", 400);
  }

  const expected = createHmac("sha256", secret)
    .update(Buffer.concat([Buffer.from(`${timestamps[0]}.`), rawBody]))
    .digest();
  const valid = signatures.some((candidate) => {
    if (!/^[a-f0-9]{64}$/i.test(candidate)) return false;
    const supplied = Buffer.from(candidate, "hex");
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  });
  if (!valid) {
    throw stripeError("STRIPE_WEBHOOK_SIGNATURE_INVALID", "The Stripe webhook signature is invalid.", 400);
  }

  let event;
  try {
    event = JSON.parse(rawBody.toString("utf8"));
  } catch {
    throw stripeError("STRIPE_WEBHOOK_PAYLOAD_INVALID", "The Stripe webhook payload is not valid JSON.", 400);
  }
  if (!event || typeof event.id !== "string" || !event.id.startsWith("evt_") ||
      typeof event.type !== "string" || !event.type) {
    throw stripeError("STRIPE_WEBHOOK_PAYLOAD_INVALID", "The Stripe webhook event is incomplete.", 400);
  }
  return event;
}
