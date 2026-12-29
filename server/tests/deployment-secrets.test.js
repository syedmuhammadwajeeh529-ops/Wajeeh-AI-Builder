import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import deploymentSecretsRouter from "../routes/deployment-secrets.js";
import { decryptDeploymentSecret, encryptDeploymentSecret } from "../deployments/environment-secrets.js";
import { secretName, secretValue } from "../routes/deployment-secrets.js";

test("deployment secrets use authenticated encryption bound to owner, project, and name", () => {
  const env = { PROVIDER_CREDENTIALS_ENCRYPTION_KEY: randomBytes(32).toString("base64") };
  const encrypted = encryptDeploymentSecret("hidden-value-123", "owner-a", "project-a", "API_TOKEN", env);
  assert.equal(encrypted.nonce.length, 12);
  assert.equal(encrypted.authTag.length, 16);
  assert.equal(decryptDeploymentSecret(encrypted, "owner-a", "project-a", "API_TOKEN", env), "hidden-value-123");
  assert.throws(() => decryptDeploymentSecret(encrypted, "owner-b", "project-a", "API_TOKEN", env), /could not be decrypted/);
  assert.throws(() => decryptDeploymentSecret(encrypted, "owner-a", "project-b", "API_TOKEN", env), /could not be decrypted/);
  assert.throws(() => decryptDeploymentSecret(encrypted, "owner-a", "project-a", "OTHER_TOKEN", env), /could not be decrypted/);
  assert.throws(() => encryptDeploymentSecret("value", "owner-a", "project-a", "NAME", {}), /not configured/);
  assert.throws(() => encryptDeploymentSecret("value", "owner-a", "project-a", "NAME", { PROVIDER_CREDENTIALS_ENCRYPTION_KEY: "bad" }), /32-byte/);
});

test("deployment secret names and values are validated", () => {
  assert.equal(secretName.safeParse("DATABASE_URL").success, true);
  assert.equal(secretName.safeParse("bad-name").success, false);
  assert.equal(secretName.safeParse("VITE_PUBLIC_TOKEN").success, false);
  assert.equal(secretValue.safeParse("value").success, true);
  assert.equal(secretValue.safeParse("line\nbreak").success, false);
  assert.equal(secretValue.safeParse("").success, false);
});

test("deployment secret API stores ciphertext only and returns metadata without values", async (t) => {
  const pool = getDatabasePool();
  const previousKey = process.env.PROVIDER_CREDENTIALS_ENCRYPTION_KEY;
  process.env.PROVIDER_CREDENTIALS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  const owner = randomUUID(), otherOwner = randomUUID(), project = randomUUID();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { id: req.headers["x-test-owner"] }; next(); });
  app.use("/secrets", deploymentSecretsRouter);
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message, code: error.code }));
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const addUser = async (id, email) => pool.execute(
    "INSERT INTO users (id, email, email_normalized, full_name, status, email_verified_at) VALUES (?, ?, ?, 'Deployment secret test', 'active', CURRENT_TIMESTAMP(3))",
    [id, email, email],
  );
  await addUser(owner, `${owner}@deployment-secrets.test`);
  await addUser(otherOwner, `${otherOwner}@deployment-secrets.test`);
  await pool.execute("INSERT INTO app_records (id, owner_id, entity, data) VALUES (?, ?, 'Project', JSON_OBJECT())", [project, owner]);
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool.execute("DELETE FROM users WHERE id IN (?, ?)", [owner, otherOwner]);
    await closeDatabasePool();
    if (previousKey === undefined) delete process.env.PROVIDER_CREDENTIALS_ENCRYPTION_KEY;
    else process.env.PROVIDER_CREDENTIALS_ENCRYPTION_KEY = previousKey;
  });
  const call = async (path, method = "GET", body, who = owner) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/secrets${path}`, {
      method, headers: { "content-type": "application/json", "x-test-owner": who },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() };
  };
  const secret = "do-not-return-this-secret-value";
  const saved = await call(`/projects/${project}/DATABASE_URL`, "PUT", { value: secret });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.masked, true);
  assert.equal(JSON.stringify(saved.body).includes(secret), false);
  const [rows] = await pool.execute("SELECT nonce, ciphertext, auth_tag, key_version FROM deployment_environment_secrets WHERE owner_id = ? AND project_id = ?", [owner, project]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].nonce.length, 12);
  assert.equal(rows[0].auth_tag.length, 16);
  assert.equal(rows[0].ciphertext.includes(Buffer.from(secret)), false);
  assert.equal(decryptDeploymentSecret(rows[0], owner, project, "DATABASE_URL"), secret);
  const listed = await call(`/projects/${project}`);
  assert.equal(listed.body.items[0].name, "DATABASE_URL");
  assert.equal(listed.body.items[0].masked, true);
  assert.equal(JSON.stringify(listed.body).includes(secret), false);
  assert.equal((await call(`/projects/${project}`, "GET", undefined, otherOwner)).status, 404);
  assert.equal((await call(`/projects/${project}/BAD-NAME`, "PUT", { value: secret })).status, 400);
  const removed = await call(`/projects/${project}/DATABASE_URL`, "DELETE");
  assert.equal(removed.body.removed, true);
});
