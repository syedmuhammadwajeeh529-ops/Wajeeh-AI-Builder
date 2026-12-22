import test from "node:test";
import assert from "node:assert/strict";
import { estimateGeneration } from "../../src/lib/ai/generation-estimate.server.js";

test("estimates batches, tokens and one message credit", () => {
  const estimate = estimateGeneration({ files: Array(4).fill({}), architecture: "abcd" });
  assert.equal(estimate.batches, 2);
  assert.equal(estimate.estimatedInputTokens, 2401);
  assert.equal(estimate.estimatedOutputTokens, 3200);
  assert.equal(estimate.estimatedTotalTokens, 5601);
  assert.equal(estimate.estimatedMessageCredits, 1);
  assert.equal(estimate.estimatedCostUsd, null);
});

test("optional per-million rates calculate estimated cost", () => {
  const estimate = estimateGeneration({ files: [{}], rates: { input: 1, output: 2 } });
  assert.equal(estimate.estimatedCostUsd, (1200 + 1600) / 1000000);
  assert.equal(estimateGeneration({ files: [{}], rates: { input: -1, output: 2 } }).estimatedCostUsd, null);
});

test("empty plans cannot be estimated", () => {
  assert.throws(() => estimateGeneration({ files: [] }));
});
