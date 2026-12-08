import assert from "node:assert/strict";
import test from "node:test";
import { createDataClient } from "../api/dataClient.js";

function response(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("first-party data requests use the HttpOnly cookie and send no bearer token", async () => {
  let captured;
  const client = createDataClient(async (url, options) => {
    captured = { url, options };
    return response({ items: [] });
  });

  await client.entities.Project.list({ limit: 25 });

  assert.equal(captured.url, "/api/data");
  assert.equal(captured.options.credentials, "include");
  assert.equal(captured.options.headers.Authorization, undefined);
  assert.deepEqual(JSON.parse(captured.options.body), {
    entity: "Project",
    operation: "list",
    options: { limit: 25 },
  });
});

test("legacy migration credential is sent only through explicit compatibility methods", async () => {
  let captured;
  const client = createDataClient(async (_url, options) => {
    captured = options;
    return response({ success: true });
  });

  await client.legacyMigration.bulkCreate("Project", [{ id: "legacy-project" }], "legacy-token");

  assert.equal(captured.credentials, "include");
  assert.equal(captured.headers.Authorization, "Bearer legacy-token");
  assert.deepEqual(JSON.parse(captured.body), {
    entity: "Project",
    operation: "bulkCreate",
    data: [{ id: "legacy-project" }],
  });
});

test("data client preserves API error status and message", async () => {
  const client = createDataClient(async () => response({ error: "Unauthorized" }, 401));
  await assert.rejects(client.entities.Project.list(), (error) => {
    assert.equal(error.status, 401);
    assert.equal(error.message, "Unauthorized");
    return true;
  });
});
