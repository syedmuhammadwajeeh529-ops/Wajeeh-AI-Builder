// Planning heuristics, not provider invoices or billing guarantees.
export function estimateGeneration({ files, architecture = "" }) {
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
    note: "Approximate generation only. Retries and provider pricing may change actual usage.",
  };
}
