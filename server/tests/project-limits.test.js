import assert from "node:assert/strict";
import test from "node:test";
import { assertProjectAllowance } from "../projects/limits.js";

function mockConnection({ planRows = [], projectCount = 0 } = {}) {
  const calls = [];
  return {
    calls,
    async execute(sql, values) {
      calls.push({ sql, values });
      if (sql.includes("FROM users WHERE")) return [[{ id: values[0] }]];
      if (sql.includes("FROM user_subscriptions")) return [planRows];
      if (sql.includes("COUNT(*) AS total")) return [[{ total: projectCount }]];
      throw new Error("Unexpected SQL in project allowance test");
    },
  };
}

test("Free accounts can create projects while below the 25-project allowance", async () => {
  const connection = mockConnection({ projectCount: 24 });
  const result = await assertProjectAllowance(connection, "user-1");
  assert.deepEqual(result, { planCode: "free", limit: 25, current: 24 });
  assert.equal(connection.calls.length, 3);
  assert.match(connection.calls[0].sql, /FOR UPDATE/);
});

test("accounts without a subscription default to the Free 25-project allowance", async () => {
  const connection = mockConnection({ projectCount: 25 });
  await assert.rejects(
    assertProjectAllowance(connection, "user-1"),
    { status: 429, code: "PROJECT_LIMIT" },
  );
});

test("active paid-plan accounts are not restricted by the Free project cap", async () => {
  const connection = mockConnection({
    planRows: [{ code: "plus" }],
    projectCount: 100,
  });
  const result = await assertProjectAllowance(connection, "user-1");
  assert.deepEqual(result, { planCode: "plus", limit: null, current: null });
  assert.equal(connection.calls.length, 2);
});
