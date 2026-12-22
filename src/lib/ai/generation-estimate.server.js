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
    estimatedMessageCredits: 1,
    estimatedCostUsd: rates && Number.isFinite(rates.input) && rates.input >= 0 && Number.isFinite(rates.output) && rates.output >= 0
      ? (inputTokens * rates.input + outputTokens * rates.output) / 1_000_000 : null,
    note: "Approximate generation only. Retries and provider pricing may change actual usage.",
  };
}

// Rates are operator-supplied USD per million tokens, keyed by provider and
// model. Unknown or malformed pricing remains unavailable rather than zero.
export function estimateWithPricing(plan, provider, model, env = process.env) {
  let rates = null;
  try {
    const pricing = JSON.parse(env.AI_TOKEN_PRICING_JSON || "{}");
    rates = pricing?.[provider]?.[model] ?? null;
  } catch {
    // Pricing is optional; generation must not fail on invalid pricing.
  }
  return { ...estimateGeneration({ ...plan, rates }), pricingProvider: provider, pricingModel: model };
}
