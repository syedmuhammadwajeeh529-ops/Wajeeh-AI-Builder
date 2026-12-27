import { getModelMetadata } from "./providers.js";

function pricingError(code, message) {
  return Object.assign(new Error(message), { code });
}

function isRate(value) {
  return Number.isFinite(Number(value)) && Number(value) >= 0;
}

function validateRates(rates) {
  if (!rates || !isRate(rates.input) || !isRate(rates.output)) return false;
  if (rates.cachedInput !== undefined && !isRate(rates.cachedInput)) return false;
  if (rates.longContext !== undefined) {
    if (!Number.isSafeInteger(Number(rates.longContextThreshold)) ||
        Number(rates.longContextThreshold) < 1 ||
        !isRate(rates.longContext.input) ||
        !isRate(rates.longContext.output) ||
        (rates.longContext.cachedInput !== undefined && !isRate(rates.longContext.cachedInput))) {
      return false;
    }
  }
  return true;
}

export function resolveTokenPricing(providerKey, model, env = process.env, now = new Date()) {
  let configured = {};
  try {
    configured = JSON.parse(env.AI_TOKEN_PRICING_JSON || "{}");
  } catch {
    throw pricingError("AI_TOKEN_PRICING_INVALID", "AI token pricing configuration is invalid.");
  }
  let catalogPricing = null;
  try {
    catalogPricing = getModelMetadata(providerKey, model).pricing;
  } catch {
    // Automatic routing may not have selected a concrete provider yet.
  }
  const candidate = configured?.[providerKey]?.[model] ?? catalogPricing;
  const date = now.toISOString().slice(0, 10);
  const rates = Array.isArray(candidate)
    ? candidate.find((entry) => (!entry.effectiveFrom || date >= entry.effectiveFrom) &&
        (!entry.effectiveUntil || date <= entry.effectiveUntil))
    : candidate;
  return validateRates(rates) ? rates : null;
}

export function calculateTokenCostUsd(rates, inputTokens, outputTokens, cachedInputTokens = 0) {
  const activeRates = rates?.longContext &&
    Number(inputTokens) > Number(rates.longContextThreshold)
    ? rates.longContext
    : rates;
  const input = Math.max(0, Number(inputTokens) || 0);
  const output = Math.max(0, Number(outputTokens) || 0);
  const cached = Math.min(input, Math.max(0, Number(cachedInputTokens) || 0));
  const uncached = input - cached;
  return (uncached * Number(activeRates.input) +
    cached * Number(activeRates.cachedInput ?? activeRates.input) +
    output * Number(activeRates.output)) / 1_000_000;
}
