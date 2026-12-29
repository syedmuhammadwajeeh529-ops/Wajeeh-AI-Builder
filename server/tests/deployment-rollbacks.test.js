import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import deploymentExecutionRouter from "../routes/deployment-execution.js";
import { encryptDeploymentSecret } from "../deployments/environment-secrets.js";

test("rollback requires a ready deployment and enforces owner scope", async (t) => {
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
  assert.equal((await call(failedDeployment)).body.code, "ROLLBACK_TARGET_NOT_READY");
  assert.equal((await call(readyWithoutArtifact)).body.code, "ROLLBACK_ARTIFACT_MISSING");
  assert.equal((await call(failedDeployment, otherOwner)).status, 404);
});


test("successful rollback creates a new deployment from the original immutable artifact", async (t) => {
  const pool = getDatabasePool();
  const previousKey = process.env.PROVIDER_CREDENTIALS_ENCRYPTION_KEY;
  const previousFetch = globalThis.fetch;
  const encryptionKey = randomBytes(32);
  process.env.PROVIDER_CREDENTIALS_ENCRYPTION_KEY = encryptionKey.toString("base64");
  const owner = randomUUID(), project = randomUUID(), profile = randomUUID();
  const version = randomUUID(), target = randomUUID(), artifact = randomUUID();
  const secret = encryptDeploymentSecret("test-netlify-token", owner, project, "NETLIFY_AUTH_TOKEN");
  const archive = Buffer.from("immutable-test-archive");
  const sha256 = createHash("sha256").update(archive).digest("hex");
  const app = express();
  app.use((req, _res, next) => { req.user = { id: req.headers["x-test-owner"] }; next(); });
  app.use("/deployments", deploymentExecutionRouter);
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message, code: error.code }));
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  await pool.execute(
    "INSERT INTO users (id, email, email_normalized, full_name, status, email_verified_at) VALUES (?, ?, ?, 'Rollback success test', 'active', CURRENT_TIMESTAMP(3))",
    [owner, `${owner}@rollback-success.test`, `${owner}@rollback-success.test`],
  );
  await pool.execute(
    "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'Project', ?, ?, JSON_OBJECT()), (?, 'ProjectVersion', ?, ?, JSON_OBJECT())",
    [project, owner, project, version, owner, project],
  );
  await pool.execute(
    "INSERT INTO deployment_profiles (id, owner_id, project_id, provider_key, name, config) VALUES (?, ?, ?, 'netlify', 'Production', JSON_OBJECT('siteId', 'test-site'))",
    [profile, owner, project],
  );
  await pool.execute(
    "INSERT INTO deployment_artifacts (id, owner_id, project_id, source_version_id, sha256, byte_size, file_count, archive) VALUES (?, ?, ?, ?, ?, ?, 1, ?)",
    [artifact, owner, project, version, sha256, archive.length, archive],
  );
  await pool.execute(
    "INSERT INTO deployments (id, owner_id, project_id, profile_id, source_version_id, artifact_id, provider_key, status) VALUES (?, ?, ?, ?, ?, ?, 'netlify', 'ready')",
    [target, owner, project, profile, version, artifact],
  );
  await pool.execute(
    "INSERT INTO deployment_environment_secrets (id, owner_id, project_id, secret_name, nonce, ciphertext, auth_tag, key_version) VALUES (?, ?, ?, 'NETLIFY_AUTH_TOKEN', ?, ?, ?, ?)",
    [randomBytes(16).toString("hex"), owner, project, secret.nonce, secret.ciphertext, secret.authTag, secret.keyVersion],
  );
  globalThis.fetch = async (url, options = {}) => {
    assert.match(String(url), /api\.netlify\.com\/api\/v1\/sites\/test-site\/deploys$/);
    assert.equal(options.method, "POST");
    assert.equal(options.headers.authorization, "Bearer test-netlify-token");
    return new Response(JSON.stringify({
      id: "netlify-rollback-deploy",
      state: "ready",
      ssl_url: "https://rollback-example.netlify.app",
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  t.after(async () => {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.PROVIDER_CREDENTIALS_ENCRYPTION_KEY;
    else process.env.PROVIDER_CREDENTIALS_ENCRYPTION_KEY = previousKey;
    await new Promise((resolve) => server.close(resolve));
    await pool.execute("DELETE FROM users WHERE id = ?", [owner]);
    await closeDatabasePool();
  });
  const response = await previousFetch(`http://127.0.0.1:${server.address().port}/deployments/${target}/rollback`, {
    method: "POST", headers: { "x-test-owner": owner },
  });
  const body = await response.json();
  assert.equal(response.status, 201);
  assert.equal(body.status, "ready");
  assert.equal(body.rollbackOfDeploymentId, target);
  assert.equal(body.deploymentUrl, "https://rollback-example.netlify.app");
  const [rows] = await pool.execute(
    "SELECT rollback_of_deployment_id, artifact_id, source_version_id, status FROM deployments WHERE id = ? AND owner_id = ?",
    [body.id, owner],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].rollback_of_deployment_id, target);
  assert.equal(rows[0].artifact_id, artifact);
  assert.equal(rows[0].source_version_id, version);
  assert.equal(rows[0].status, "ready");
});
