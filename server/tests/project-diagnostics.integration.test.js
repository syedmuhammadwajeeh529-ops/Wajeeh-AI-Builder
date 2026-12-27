import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import diagnosticsRouter from "../routes/diagnostics.js";

test("diagnostics API analyzes only projects owned by the authenticated account", async (t) => {
  const pool = getDatabasePool();
  const owner = randomUUID();
  const otherOwner = randomUUID();
  const projectId = randomUUID();
  await pool.execute(
    "INSERT INTO users (id, email, email_normalized, full_name, status, email_verified_at) VALUES (?, ?, ?, 'Diagnostics owner', 'active', CURRENT_TIMESTAMP(3)), (?, ?, ?, 'Other owner', 'active', CURRENT_TIMESTAMP(3))",
    [owner, `${owner}@diagnostics.test`, `${owner}@diagnostics.test`, otherOwner, `${otherOwner}@diagnostics.test`, `${otherOwner}@diagnostics.test`],
  );
  await pool.execute(
    "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'Project', ?, ?, CAST(? AS JSON))",
    [projectId, owner, projectId, JSON.stringify({ name: "Diagnostics fixture", previewable: false })],
  );
  await pool.execute(
    "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'ProjectFile', ?, ?, CAST(? AS JSON))",
    [randomUUID(), owner, projectId, JSON.stringify({ project_id: projectId, path: "src/main.js", kind: "file", content: "export const value = ;" })],
  );

  const app = express();
  app.use(express.json());
  app.use((request, _response, next) => {
    request.user = { id: request.headers["x-test-owner"] };
    next();
  });
  app.use("/diagnostics", diagnosticsRouter);
  app.use((error, _request, response, _next) => {
    response.status(error.status || 500).json({ error: error.message });
  });
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool.execute("DELETE FROM app_records WHERE project_id = ? AND owner_id = ?", [projectId, owner]);
    await pool.execute("DELETE FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ?", [projectId, owner]);
    await pool.execute("DELETE FROM users WHERE id IN (?, ?)", [owner, otherOwner]);
    await closeDatabasePool();
  });

  const call = async (who) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/diagnostics/${projectId}/run`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-owner": who },
      body: JSON.stringify({}),
    });
    return { status: response.status, body: await response.json() };
  };

  const owned = await call(owner);
  assert.equal(owned.status, 200);
  assert.equal(owned.body.project.name, "Diagnostics fixture");
  assert.ok(owned.body.diagnostics.some((item) => item.code === "SYNTAX_ERROR"));
  const foreign = await call(otherOwner);
  assert.equal(foreign.status, 404);
  const foreignExecution = await fetch(`http://127.0.0.1:${server.address().port}/diagnostics/${projectId}/execute`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-owner": otherOwner },
    body: JSON.stringify({}),
  });
  assert.equal(foreignExecution.status, 404);
});
