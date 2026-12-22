import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import router from "../routes/sdk.js";

test("SDK entity API persists validated records within the owning project", async (t) => {
  const db = getDatabasePool();
  const owner = randomUUID();
  const otherOwner = randomUUID();
  const project = randomUUID();
  const otherProject = randomUUID();
  const app = express();
  app.use(express.json());
  app.use("/api/sdk", (req, _res, next) => {
    req.user = { id: req.headers["x-test-owner"] || owner };
    next();
  }, router);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  const entityPath = (projectId = project) => "/api/sdk/projects/" + projectId + "/entities/Product";
  const request = async (path, method = "GET", body, requestOwner = owner) => {
    const response = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", "x-test-owner": requestOwner },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, data: response.status === 204 ? null : await response.json() };
  };
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await db.execute("DELETE FROM project_entity_definitions WHERE project_id IN (?, ?)", [project, otherProject]);
    await db.execute("DELETE FROM app_records WHERE project_id IN (?, ?)", [project, otherProject]);
    await closeDatabasePool();
  });

  for (const [id, ownerId] of [[project, owner], [otherProject, otherOwner]]) {
    await db.execute(
      "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'Project', ?, ?, CAST(? AS JSON))",
      [id, ownerId, id, "{}"],
    );
    await db.execute(
      "INSERT INTO project_entity_definitions (project_id, owner_id, name, definition) VALUES (?, ?, 'Product', CAST(? AS JSON))",
      [id, ownerId, JSON.stringify({ name: "Product", fields: { title: { type: "string", required: true }, price: { type: "number" } } })],
    );
  }

  assert.equal((await request(entityPath(), "POST", { data: { title: "Tea", unknown: true } })).status, 400);
  assert.equal((await request(entityPath(), "POST", { data: { price: 3 } })).status, 400);
  const created = await request(entityPath(), "POST", { data: { title: "Tea", price: 3.5 } });
  assert.equal(created.status, 201);
  assert.equal(created.data.title, "Tea");
  assert.equal(created.data.project_id, project);

  const listed = await request(entityPath());
  assert.equal(listed.status, 200);
  assert.equal(listed.data.items.length, 1);
  assert.equal(listed.data.items[0].id, created.data.id);

  const updated = await request(entityPath() + "/" + created.data.id, "PATCH", { data: { price: 4 } });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.title, "Tea");
  assert.equal(updated.data.price, 4);

  assert.equal((await request(entityPath(), "GET", undefined, otherOwner)).data.items.length, 0);
  assert.equal((await request(entityPath(otherProject), "GET", undefined, owner)).status, 404);
  assert.equal((await request(entityPath() + "/" + created.data.id, "GET", undefined, otherOwner)).status, 404);
  assert.equal((await request(entityPath() + "/" + created.data.id, "DELETE")).status, 204);
  assert.equal((await request(entityPath() + "/" + created.data.id)).status, 404);
});
