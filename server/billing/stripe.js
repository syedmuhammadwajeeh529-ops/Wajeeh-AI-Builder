const STRIPE_API_ORIGIN = "https://api.stripe.com";
const STRIPE_REQUEST_TIMEOUT_MS = 15_000;

export function readStripeConfig(env = process.env) {
  const secretKey = String(env.STRIPE_SECRET_KEY || "").trim();
  const webhookSecret = String(env.STRIPE_WEBHOOK_SECRET || "").trim();

  if (!secretKey) {
    throw stripeError("STRIPE_NOT_CONFIGURED", "Stripe billing is not configured on the server.", 503);
  }
  if (!/^(sk_test_|sk_live_)[A-Za-z0-9_]+$/.test(secretKey)) {
    throw stripeError("STRIPE_SECRET_KEY_INVALID", "STRIPE_SECRET_KEY must be a valid Stripe test or live secret key.", 503);
  }
  if (webhookSecret && !/^whsec_[A-Za-z0-9]+$/.test(webhookSecret)) {
    throw stripeError("STRIPE_WEBHOOK_SECRET_INVALID", "STRIPE_WEBHOOK_SECRET is not a valid Stripe webhook signing secret.", 503);
  }

  return {
    secretKey,
    webhookSecret: webhookSecret || null,
    mode: secretKey.startsWith("sk_live_") ? "live" : "test",
  };
}

export function stripeError(code, message, status = 502) {
  return Object.assign(new Error(message), { code, status });
}

export async function stripeApiRequest(path, {
  method = "GET",
  params,
  body,
  idempotencyKey,
  env = process.env,
  fetchImpl = globalThis.fetch,
} = {}) {
  const config = readStripeConfig(env);
  const normalizedPath = String(path || "").replace(/^\\/+/, "");
  if (!/^v1\\/[A-Za-z0-9_./-]+$/.test(normalizedPath) || normalizedPath.includes("..")) {
    throw stripeError("STRIPE_PATH_INVALID", "The requested Stripe API path is invalid.", 400);
  }
  if (typeof fetchImpl !== "function") {
    throw stripeError("STRIPE_FETCH_UNAVAILABLE", "The server cannot reach the Stripe API.", 503);
  }

  const url = new URL(normalizedPath, `${STRIPE_API_ORIGIN}/`);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
  }
  const headers = {
    Authorization: `Bearer ${config.secretKey}`,
    "Content-Type": "application/x-www-form-urlencoded",
  };
  if (idempotencyKey) headers["Idempotency-Key"] = String(idempotencyKey).slice(0, 255);

  let response;
  try {
    response = await fetchImpl(url, {
      method,
      headers,
      ...(body ? { body: body instanceof URLSearchParams ? body.toString() : String(body) } : {}),
      signal: AbortSignal.timeout(STRIPE_REQUEST_TIMEOUT_MS),
      redirect: "error",
    });
  } catch {
    throw stripeError("STRIPE_API_UNAVAILABLE", "Stripe could not be reached. Please try again.", 503);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw stripeError("STRIPE_RESPONSE_INVALID", "Stripe returned an unreadable response.", 502);
  }
  if (!response.ok) {
    const code = payload?.error?.code;
    throw stripeError(
      "STRIPE_REQUEST_FAILED",
      "Stripe could not complete the billing request.",
      response.status >= 500 ? 503 : 400,
    );
  }
  return payload;
}
