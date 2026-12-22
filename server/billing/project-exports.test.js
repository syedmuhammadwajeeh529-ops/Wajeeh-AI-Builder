import test from "node:test";
import assert from "node:assert/strict";
import { exportPeriod } from "../routes/exports.js";

test("export allowance renews at the next UTC month boundary", () => {
  assert.deepEqual(exportPeriod(new Date("2026-12-31T23:59:59.999Z")), {
    start: "2026-12-01", resets_at: "2027-01-01T00:00:00.000Z",
  });
  assert.deepEqual(exportPeriod(new Date("2027-01-01T00:00:00.000Z")), {
    start: "2027-01-01", resets_at: "2027-02-01T00:00:00.000Z",
  });
});
