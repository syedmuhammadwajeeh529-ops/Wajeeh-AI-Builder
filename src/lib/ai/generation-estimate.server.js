// Planning heuristics, not provider invoices or billing guarantees.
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
    estimatedCostUsd: rates && Number.isFinite(rates.input) && rates.input >= 0 && Number.isFinite(rates.output) && rates.output >= 0
      ? (inputTokens * rates.input + outputTokens * rates.output) / 1_000_000 : null,
    note: "Approximate generation only. Retries and provider pricing may change actual usage.",
  };
}

// Rates are operator-supplied USD per million tokens, keyed by provider and
// model. Unknown or malformed pricing remains unavailable rather than zero.
const DEFAULT_TOKEN_PRICING = {
  gemini: {
    "gemini-3.8-flash": [
      { effectiveUntil: "2026-12-31", input: 0.75, output: 3.75 },
      { effectiveFrom: "2027-01-01", input: 1.5, output: 7.5 },
    ],
  },
};

export function estimateWithPricing(plan, provider, model, env = process.env) {
  let rates = null;
  try {
    const pricing = JSON.parse(env.AI_TOKEN_PRICING_JSON || "{}");
    const configured = pricing?.[provider]?.[model] ?? DEFAULT_TOKEN_PRICING?.[provider]?.[model] ?? null;
    const date = new Date().toISOString().slice(0, 10);
    rates = Array.isArray(configured)
      ? configured.find((entry) => (!entry.effectiveFrom || date >= entry.effectiveFrom) &&
          (!entry.effectiveUntil || date <= entry.effectiveUntil)) ?? null
      : configured;
  } catch {
    // Invalid optional overrides do not replace the built-in provider schedule.
  }
  const estimate = estimateGeneration({ ...plan, rates });
  const creditUsd = Number(env.MESSAGE_CREDIT_USD_VALUE || "0.01");
  const estimatedMessageCredits = estimate.estimatedCostUsd === null || !Number.isFinite(creditUsd) || creditUsd <= 0
    ? null
    : Math.round((estimate.estimatedCostUsd / creditUsd) * 10) / 10;
  return { ...estimate, estimatedMessageCredits, creditUsdValue: creditUsd, pricingProvider: provider, pricingModel: model };
}
