import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import { requireSessionUser } from "../auth/session.js";
import router from "../routes/entity-definitions.js";

test("entity definition HTTP API validates and persists owner-scoped schemas", async (t) => {
  const db = getDatabasePool();
  const owner = randomUUID();
  const project = randomUUID();
  const app = express();
  app.use(express.json());
  app.use("/private", requireSessionUser, router);
  app.use("/entities", (req, _res, next) => { req.user = { id: owner }; next(); }, router);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await db.execute("DELETE FROM project_entity_definitions WHERE project_id = ?", [project]);
    await db.execute("DELETE FROM app_records WHERE entity = 'Project' AND id = ?", [project]);
    await closeDatabasePool();
  });
  await db.execute("INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'Project', ?, ?, CAST(? AS JSON))", [project, owner, project, "{}"]);
  const definition = { name: "Product", fields: { title: { type: "string", required: true } } };
  const request = async (path, method = "GET", body) => {
    const response = await fetch(base + path, { method, headers: { "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, data: await response.json() };
  };
  assert.equal((await request("/private/" + project)).status, 401);
  const path = "/entities/" + project;
  assert.equal((await request(path, "POST", { definition: {} })).status, 400);
  assert.equal((await request("/entities/missing", "POST", { definition })).status, 404);
  const created = await request(path, "POST", { definition });
  assert.equal(created.status, 201);
  assert.equal(created.data.revision, 1);
  assert.equal((await request(path, "POST", { definition })).status, 409);
  assert.equal((await request(path)).data.items.length, 1);
  assert.equal((await request(path + "/Product")).data.definition.name, "Product");
  assert.equal((await request(path + "/Product", "PUT", { definition, revision: 1 })).data.revision, 2);
  assert.equal((await request(path + "/Product", "PUT", { definition, revision: 1 })).status, 409);
  assert.equal((await request(path + "/Product", "DELETE", { revision: 1 })).status, 409);
  assert.equal((await request(path + "/Product", "DELETE", { revision: 2 })).status, 200);
  assert.equal((await request(path + "/Product")).status, 404);
});
