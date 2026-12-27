// Planning heuristics, not provider invoices or billing guarantees.
import { calculateTokenCostUsd, resolveTokenPricing } from "./pricing.js";

function hasValidRates(rates) {
  if (!rates ||
      !Number.isFinite(Number(rates.input)) || Number(rates.input) < 0 ||
      !Number.isFinite(Number(rates.output)) || Number(rates.output) < 0 ||
      (rates.cachedInput !== undefined &&
        (!Number.isFinite(Number(rates.cachedInput)) || Number(rates.cachedInput) < 0))) return false;
  if (rates.longContext !== undefined) {
    return Number.isSafeInteger(Number(rates.longContextThreshold)) &&
      Number(rates.longContextThreshold) > 0 &&
      Number.isFinite(Number(rates.longContext.input)) && Number(rates.longContext.input) >= 0 &&
      Number.isFinite(Number(rates.longContext.output)) && Number(rates.longContext.output) >= 0 &&
      (rates.longContext.cachedInput === undefined ||
        (Number.isFinite(Number(rates.longContext.cachedInput)) && Number(rates.longContext.cachedInput) >= 0));
  }
  return true;
}

export function estimateGeneration({ files, architecture = "", rates = null }) {
  if (!Array.isArray(files) || !files.length) throw new Error("A non-empty file plan is required.");
  const batches = Math.ceil(files.length / 3);
  const inputTokens = Math.ceil(architecture.length / 4) + 1200 * batches;
  const outputTokens = files.length * 800;
  return {
    fileCount: files.length,
    batches,
    estimatedInputTokens: inputTokens,
    estimatedOutputTokens: outputTokens,
    estimatedTotalTokens: inputTokens + outputTokens,
    estimatedMessageCredits: null,
    estimatedCostUsd: hasValidRates(rates) ? calculateTokenCostUsd(rates, inputTokens, outputTokens) : null,
    note: "Approximate generation only. Retries and provider pricing may change actual usage.",
  };
}

export function estimateWithPricing(plan, provider, model, env = process.env) {
  let rates = null;
  try {
    rates = resolveTokenPricing(provider, model, env);
  } catch {
    // Invalid optional overrides do not replace the built-in provider schedule.
    rates = resolveTokenPricing(provider, model, { ...env, AI_TOKEN_PRICING_JSON: "{}" });
  }
  const estimate = estimateGeneration({ ...plan, rates });
  const creditUsd = Number(env.MESSAGE_CREDIT_USD_VALUE || "0.01");
  const estimatedMessageCredits = estimate.estimatedCostUsd === null || !Number.isFinite(creditUsd) || creditUsd <= 0
    ? null
    : Math.round((estimate.estimatedCostUsd / creditUsd) * 10) / 10;
  return { ...estimate, estimatedMessageCredits, creditUsdValue: creditUsd, pricingProvider: provider, pricingModel: model };
}
