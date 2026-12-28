import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import deploymentExecutionRouter from "../routes/deployment-execution.js";

test("rollback rejects deployments that are not successful and hides other owners' deployments", async (t) => {
  const pool = getDatabasePool();
  const owner = randomUUID(), otherOwner = randomUUID(), project = randomUUID();
  const profile = randomUUID(), failedDeployment = randomUUID(), readyWithoutArtifact = randomUUID();
  const app = express();
  app.use((req, _res, next) => { req.user = { id: req.headers["x-test-owner"] }; next(); });
  app.use("/deployments", deploymentExecutionRouter);
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message, code: error.code }));
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const addUser = (id) => pool.execute(
    "INSERT INTO users (id, email, email_normalized, full_name, status, email_verified_at) VALUES (?, ?, ?, 'Rollback test', 'active', CURRENT_TIMESTAMP(3))",
    [id, `${id}@rollback.test`, `${id}@rollback.test`],
  );
  await addUser(owner);
  await addUser(otherOwner);
  await pool.execute(
    "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'Project', ?, ?, JSON_OBJECT())",
    [project, owner, project],
  );
  await pool.execute(
    "INSERT INTO deployment_profiles (id, owner_id, project_id, provider_key, name, config) VALUES (?, ?, ?, 'netlify', 'Production', JSON_OBJECT('siteId', 'test-site'))",
    [profile, owner, project],
  );
  await pool.execute(
    "INSERT INTO deployments (id, owner_id, project_id, profile_id, provider_key, status) VALUES (?, ?, ?, ?, 'netlify', 'failed'), (?, ?, ?, ?, 'netlify', 'ready')",
    [failedDeployment, owner, project, profile, readyWithoutArtifact, owner, project, profile],
  );
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool.execute("DELETE FROM users WHERE id IN (?, ?)", [owner, otherOwner]);
    await closeDatabasePool();
  });
  const call = async (id, who = owner) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/deployments/${id}/rollback`, {
      method: "POST", headers: { "x-test-owner": who },
    });
    return { status: response.status, body: await response.json() };
  };
  assert.equal((await call(failedDeployment)).body.code, "ROLLBACK_TARGET_NOT_FOUND");
  assert.equal((await call(readyWithoutArtifact)).body.code, "ROLLBACK_TARGET_NOT_FOUND");
  assert.equal((await call(failedDeployment, otherOwner)).status, 404);
});
