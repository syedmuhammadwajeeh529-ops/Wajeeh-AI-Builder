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
