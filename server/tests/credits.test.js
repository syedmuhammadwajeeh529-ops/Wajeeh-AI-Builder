import assert from "node:assert/strict";
import test from "node:test";
import { creditError, getUtcCreditPeriods } from "../billing/credits.js";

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
