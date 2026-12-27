import assert from "node:assert/strict";
import test from "node:test";
import { calculateMessageUsageCost, creditError, getUtcCreditPeriods } from "../billing/credits.js";

test("UTC credit period uses the first and last calendar day of the month", () => {
  assert.deepEqual(
    getUtcCreditPeriods(new Date("2026-12-21T10:30:00.000Z")),
    {
      periodStart: "2026-12-01",
      periodEnd: "2026-12-31",
      usageDate: "2026-12-21",
    },
  );
});

test("UTC credit period handles February in a leap year", () => {
  assert.deepEqual(
    getUtcCreditPeriods(new Date("2028-02-29T23:59:59.000Z")),
    {
      periodStart: "2028-02-01",
      periodEnd: "2028-02-29",
      usageDate: "2028-02-29",
    },
  );
});

test("UTC credit period rolls over at UTC midnight and month boundaries", () => {
  assert.deepEqual(
    getUtcCreditPeriods(new Date("2027-01-01T00:00:00.000Z")),
    {
      periodStart: "2027-01-01",
      periodEnd: "2027-01-31",
      usageDate: "2027-01-01",
    },
  );
});

test("credit errors preserve machine-readable status and code", () => {
  const error = creditError("DAILY_MESSAGE_LIMIT", "Daily limit reached");
  assert.equal(error.code, "DAILY_MESSAGE_LIMIT");
  assert.equal(error.status, 429);
  assert.equal(error.message, "Daily limit reached");
});

test("converts Gemini token usage to tenths of a credit at the configured value", () => {
  const result = calculateMessageUsageCost({
    providerKey: "gemini",
    model: "gemini-3.8-flash",
    inputTokens: 1000,
    outputTokens: 1000,
  }, { MESSAGE_CREDIT_USD_VALUE: "0.01" }, new Date("2026-12-22T00:00:00.000Z"));
  assert.equal(result.costUsd, 0.0045);
  assert.equal(result.credits, 0.5);
});

test("uses the scheduled Gemini rate increase from January 1, 2027", () => {
  const result = calculateMessageUsageCost({
    providerKey: "gemini",
    model: "gemini-3.8-flash",
    inputTokens: 1000,
    outputTokens: 1000,
  }, { MESSAGE_CREDIT_USD_VALUE: "0.01" }, new Date("2027-01-01T00:00:00.000Z"));
  assert.equal(result.costUsd, 0.009);
  assert.equal(result.credits, 0.9);
});

test("applies the cached input rate when provider usage reports cached tokens", () => {
  const result = calculateMessageUsageCost({
    providerKey: "gemini",
    model: "gemini-3.8-flash",
    inputTokens: 1000,
    cachedInputTokens: 500,
    outputTokens: 1000,
  }, { MESSAGE_CREDIT_USD_VALUE: "0.01" }, new Date("2026-12-22T00:00:00.000Z"));
  assert.equal(result.costUsd, 0.0041625);
});


test("prices GPT-6 models from the built-in catalog", () => {
  const result = calculateMessageUsageCost({
    providerKey: "openai",
    model: "gpt-6.2-sol",
    inputTokens: 1000,
    outputTokens: 1000,
  }, { MESSAGE_CREDIT_USD_VALUE: "0.01" });
  assert.equal(result.costUsd, 0.012);
  assert.equal(result.credits, 1.2);
});

test("applies GPT-6.3 Astra long-context pricing above its published threshold", () => {
  const result = calculateMessageUsageCost({
    providerKey: "openai",
    model: "gpt-6.3-astra",
    inputTokens: 300_000,
    outputTokens: 1000,
  }, { MESSAGE_CREDIT_USD_VALUE: "0.01" });
  assert.equal(result.costUsd, 4.86);
});

test("prices lower-cost Gemini models from the shared catalog", () => {
  const result = calculateMessageUsageCost({
    providerKey: "gemini",
    model: "gemini-3.5-flash-lite",
    inputTokens: 1000,
    outputTokens: 1000,
  }, { MESSAGE_CREDIT_USD_VALUE: "0.01" });
  assert.equal(result.costUsd, 0.0028);
  assert.equal(result.credits, 0.3);
});

test("operator pricing overrides take precedence over model catalog defaults", () => {
  const result = calculateMessageUsageCost({
    providerKey: "openai",
    model: "gpt-6-luna",
    inputTokens: 1000,
    outputTokens: 1000,
  }, {
    MESSAGE_CREDIT_USD_VALUE: "0.01",
    AI_TOKEN_PRICING_JSON: JSON.stringify({
      openai: { "gpt-6-luna": { input: 1, output: 2 } },
    }),
  });
  assert.equal(result.costUsd, 0.003);
});

test("models without a configured price remain unavailable rather than free", () => {
  assert.throws(
    () => calculateMessageUsageCost({
      providerKey: "openrouter",
      model: "openrouter/free",
      inputTokens: 100,
      outputTokens: 100,
    }, {}),
    { code: "AI_TOKEN_PRICING_UNAVAILABLE" },
  );
});


test("prices Gemini 4 frontier models using their standard catalog rates", () => {
  const neon = calculateMessageUsageCost({
    providerKey: "gemini",
    model: "gemini-4-neon",
    inputTokens: 1000,
    outputTokens: 1000,
  }, { MESSAGE_CREDIT_USD_VALUE: "0.01" });
  const carbon = calculateMessageUsageCost({
    providerKey: "gemini",
    model: "gemini-4-carbon",
    inputTokens: 1000,
    outputTokens: 1000,
  }, { MESSAGE_CREDIT_USD_VALUE: "0.01" });
  assert.equal(neon.costUsd, 0.018);
  assert.equal(carbon.costUsd, 0.024);
});


test("applies the model-specific long-context tier to every GPT-6 model", () => {
  const cases = [
    ["gpt-6.2-sol", 1.215],
    ["gpt-6.1-terra", 0.6075],
    ["gpt-6-luna", 0.06075],
  ];
  for (const [model, expectedCost] of cases) {
    const result = calculateMessageUsageCost({
      providerKey: "openai",
      model,
      inputTokens: 300_000,
      outputTokens: 1000,
    }, { MESSAGE_CREDIT_USD_VALUE: "0.01" });
    assert.equal(result.costUsd, expectedCost);
  }
});


test("prices Gemini Helium using its published standard API rates", () => {
  const result = calculateMessageUsageCost({
    providerKey: "gemini",
    model: "gemini-helium",
    inputTokens: 1000,
    outputTokens: 1000,
  }, { MESSAGE_CREDIT_USD_VALUE: "0.01" });
  assert.equal(result.costUsd, 0.009);
  assert.equal(result.credits, 0.9);
});


test("switches Gemini 3.8 Flash to its scheduled 2027 standard price", () => {
  const usage = {
    providerKey: "gemini",
    model: "gemini-3.8-flash",
    inputTokens: 1000,
    outputTokens: 1000,
  };
  const env = { MESSAGE_CREDIT_USD_VALUE: "0.01" };
  const before = calculateMessageUsageCost(usage, env, new Date("2026-12-31T23:59:59.000Z"));
  const after = calculateMessageUsageCost(usage, env, new Date("2027-01-01T00:00:00.000Z"));
  assert.equal(before.costUsd, 0.0045);
  assert.equal(after.costUsd, 0.009);
});
