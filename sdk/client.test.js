import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "./index.js";

test("entity operations use the project-scoped SDK API", async () => {
  const calls = [];
  const client = createClient({ baseUrl: "https://example.test/api/sdk/", projectId: "project 1", fetch: async (url, options) => {
    calls.push([url, options]);
    return { ok: true, status: 200, json: async () => ({ id: "1" }) };
  } });
  const products = client.entities.of("Product");
  await products.list({ limit: 25 });
  await products.create({ title: "Mango" });
  await products.get("1");
  await products.update("1", { title: "Apple" });
  await products.delete("1");
  assert.deepEqual(calls.map(([url, options]) => [url, options.method]), [
    ["https://example.test/api/sdk/projects/project%201/entities/Product?limit=25", "GET"],
    ["https://example.test/api/sdk/projects/project%201/entities/Product", "POST"],
    ["https://example.test/api/sdk/projects/project%201/entities/Product/1", "GET"],
    ["https://example.test/api/sdk/projects/project%201/entities/Product/1", "PATCH"],
    ["https://example.test/api/sdk/projects/project%201/entities/Product/1", "DELETE"],
  ]);
  assert.equal(calls[1][1].body, JSON.stringify({ data: { title: "Mango" } }));
  assert.equal(calls[4][1].credentials, "include");
});

test("requires a project ID and validates entity names", () => {
  assert.throws(() => createClient({ baseUrl: "" }), /baseUrl/);
  assert.throws(() => createClient({ baseUrl: "/api/sdk" }), /projectId/);
  const client = createClient({ projectId: "project-1" });
  assert.throws(() => client.entities.of("bad name"), /Entity name/);
});

test("reports HTTP failures with the API error message", async () => {
  const client = createClient({ projectId: "project-1", fetch: async () => ({
    ok: false, status: 404, json: async () => ({ error: "Record not found" }),
  }) });
  await assert.rejects(client.entities.of("Product").list(), (error) => error.status === 404 && /Record not found/.test(error.message));
});
