import test from "node:test";
import assert from "node:assert/strict";
import { estimateGeneration, estimateWithPricing } from "../../src/lib/ai/generation-estimate.server.js";

test("estimates batches and tokens without pretending every task costs one credit", () => {
  const estimate = estimateGeneration({ files: Array(4).fill({}), architecture: "abcd" });
  assert.equal(estimate.batches, 2);
  assert.equal(estimate.estimatedInputTokens, 2401);
  assert.equal(estimate.estimatedOutputTokens, 3200);
  assert.equal(estimate.estimatedTotalTokens, 5601);
  assert.equal(estimate.estimatedMessageCredits, null);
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

test("priced estimates convert provider cost into tenths of a message credit", () => {
  const estimate = estimateWithPricing(
    { files: [{}], architecture: "" },
    "gemini",
    "gemini-3.8-flash",
    {
      MESSAGE_CREDIT_USD_VALUE: "0.01",
      AI_TOKEN_PRICING_JSON: JSON.stringify({
        gemini: { "gemini-3.8-flash": { input: 0.75, output: 3.75 } },
      }),
    },
  );
  assert.equal(estimate.estimatedCostUsd, (1200 * 0.75 + 800 * 3.75) / 1_000_000);
  assert.equal(estimate.estimatedMessageCredits, 0.4);
});


test("estimates supported OpenAI models using built-in catalog pricing", () => {
  const estimate = estimateWithPricing(
    { files: [{}], architecture: "" },
    "openai",
    "gpt-6.3-astra",
    { MESSAGE_CREDIT_USD_VALUE: "0.01" },
  );
  assert.equal(estimate.estimatedCostUsd, (1200 * 8 + 800 * 40) / 1_000_000);
  assert.equal(estimate.pricingModel, "gpt-6.3-astra");
});

test("invalid optional pricing overrides fall back to the built-in model schedule for estimates", () => {
  const estimate = estimateWithPricing(
    { files: [{}], architecture: "" },
    "openai",
    "gpt-6-luna",
    { MESSAGE_CREDIT_USD_VALUE: "0.01", AI_TOKEN_PRICING_JSON: "not-json" },
  );
  assert.equal(estimate.estimatedCostUsd, (1200 * 0.1 + 800 * 0.5) / 1_000_000);
});
