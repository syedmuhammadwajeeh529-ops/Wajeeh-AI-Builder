import { stripeApiRequest, stripeError } from "./stripe.js";

const PLAN_PRICE_ENV = Object.freeze({
  plus: "STRIPE_PRICE_PLUS_MONTHLY",
  pro: "STRIPE_PRICE_PRO_MONTHLY",
});

function readAppOrigin(env) {
  const raw = String(env.APP_URL || "http://localhost:5173").trim();
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw stripeError("BILLING_APP_URL_INVALID", "APP_URL must be a valid application origin.", 503);
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    !["http:", "https:"].includes(url.protocol)
    || (url.protocol !== "https:" && !local)
    || url.username
    || url.password
    || url.pathname !== "/"
    || url.search
    || url.hash
  ) {
    throw stripeError("BILLING_APP_URL_INVALID", "APP_URL must be a trusted HTTPS application origin.", 503);
  }
  return url.origin;
}

export function buildCheckoutSessionParams({ user, planCode, env = process.env }) {
  const normalizedPlan = String(planCode || "").trim().toLowerCase();
  const priceEnvName = PLAN_PRICE_ENV[normalizedPlan];
  if (!priceEnvName) {
    throw stripeError("BILLING_PLAN_INVALID", "Choose a supported paid plan.", 400);
  }

  const priceId = String(env[priceEnvName] || "").trim();
  if (!/^price_[A-Za-z0-9]+$/.test(priceId)) {
    throw stripeError("BILLING_PRICE_NOT_CONFIGURED", "This paid plan is not configured for checkout yet.", 503);
  }

  const userId = String(user?.id || "").trim();
  const email = String(user?.email || "").trim().toLowerCase();
  if (!userId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw stripeError("BILLING_USER_INVALID", "A valid signed-in account is required for checkout.", 401);
  }

  const appOrigin = readAppOrigin(env);
  const params = new URLSearchParams();
  params.set("mode", "subscription");
  params.set("success_url", `${appOrigin}/?billing=success&session_id={CHECKOUT_SESSION_ID}`);
  params.set("cancel_url", `${appOrigin}/?billing=cancelled`);
  params.set("client_reference_id", userId);
  params.set("customer_email", email);
  params.set("line_items[0][price]", priceId);
  params.set("line_items[0][quantity]", "1");
  params.set("metadata[user_id]", userId);
  params.set("metadata[plan_code]", normalizedPlan);
  params.set("subscription_data[metadata][user_id]", userId);
  params.set("subscription_data[metadata][plan_code]", normalizedPlan);
  return { params, planCode: normalizedPlan };
}

export async function createCheckoutSession({
  user,
  planCode,
  idempotencyKey,
  env = process.env,
  stripeRequest = stripeApiRequest,
}) {
  const key = String(idempotencyKey || "").trim();
  if (key.length < 8 || key.length > 255 || /[\r\n]/.test(key)) {
    throw stripeError("BILLING_IDEMPOTENCY_KEY_REQUIRED", "A valid Idempotency-Key header is required.", 400);
  }

  const { params, planCode: normalizedPlan } = buildCheckoutSessionParams({ user, planCode, env });
  const session = await stripeRequest("v1/checkout/sessions", {
    method: "POST",
    body: params,
    idempotencyKey: key,
    env,
  });

  let checkoutUrl;
  try {
    checkoutUrl = new URL(session?.url);
  } catch {
    throw stripeError("BILLING_CHECKOUT_RESPONSE_INVALID", "Stripe did not return a valid checkout URL.", 502);
  }
  if (checkoutUrl.protocol !== "https:" || checkoutUrl.hostname !== "checkout.stripe.com" || !String(session?.id || "").startsWith("cs_")) {
    throw stripeError("BILLING_CHECKOUT_RESPONSE_INVALID", "Stripe returned an unexpected checkout response.", 502);
  }

  return { id: session.id, url: checkoutUrl.toString(), planCode: normalizedPlan, mode: "subscription" };
}
