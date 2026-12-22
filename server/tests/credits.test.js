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
