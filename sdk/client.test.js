import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "./index.js";

test("entity operations use the configured transport", async () => {
  const calls = [];
  const client = createClient({ baseUrl: "https://example.test/api/", fetch: async (url, options) => {
    calls.push([url, options]);
    return { ok: true, status: 200, json: async () => ({ id: "1" }) };
  } });
  const products = client.entities.of("Product");
  await products.list();
  await products.create({ name: "Mango" });
  await products.get("1");
  await products.update("1", { name: "Apple" });
  await products.delete("1");
  assert.deepEqual(calls.map(([url, options]) => [url, options.method]), [
    ["https://example.test/api/entities/Product", "GET"],
    ["https://example.test/api/entities/Product", "POST"],
    ["https://example.test/api/entities/Product/1", "GET"],
    ["https://example.test/api/entities/Product/1", "PATCH"],
    ["https://example.test/api/entities/Product/1", "DELETE"],
  ]);
  assert.equal(calls[1][1].body, JSON.stringify({ name: "Mango" }));
});

test("reports HTTP failures", async () => {
  const client = createClient({ baseUrl: "/api", fetch: async () => ({ ok: false, status: 404 }) });
  await assert.rejects(client.entities.of("Product").list(), /404/);
});
