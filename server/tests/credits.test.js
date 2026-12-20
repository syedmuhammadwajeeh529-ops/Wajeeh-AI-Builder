import assert from "node:assert/strict";
import test from "node:test";
import { getUtcCreditPeriods } from "../credits.js";

test("message credit periods use UTC calendar days and months", () => {
  assert.deepEqual(getUtcCreditPeriods(new Date("2026-12-20T23:59:59.000Z")), {
    today: "2026-12-20",
    monthStart: "2026-12-01",
    monthEnd: "2026-12-31",
  });
  assert.deepEqual(getUtcCreditPeriods(new Date("2027-01-01T00:00:00.000Z")), {
    today: "2027-01-01",
    monthStart: "2027-01-01",
    monthEnd: "2027-01-31",
  });
  assert.deepEqual(getUtcCreditPeriods(new Date("2028-02-29T12:00:00.000Z")), {
    today: "2028-02-29",
    monthStart: "2028-02-01",
    monthEnd: "2028-02-29",
  });
});
