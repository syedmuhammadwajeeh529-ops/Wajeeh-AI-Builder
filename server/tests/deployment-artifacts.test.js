import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import deploymentArtifactsRouter from "../routes/deployment-artifacts.js";
import { isDeployableSourcePath } from "../deployments/artifacts.js";

test("deployment artifact source excludes environment secrets, private keys, and dependency folders", () => {
  for (const path of [".env", ".env.local", "config/.env.production", "id_rsa", "certs/private.pem", "node_modules/pkg/index.js", ".git/config", ".npmrc", ".pypirc", ".netrc", ".git-credentials", ".aws/credentials", ".ssh/id_ed25519", ".docker/config.json", "config/service-account-prod.json", "application_default_credentials.json", "../outside.txt", "/absolute/path.txt", "C:\\private\\file.txt"]) {
    assert.equal(isDeployableSourcePath(path), false, path);
  }
  for (const path of [".env.example", ".env.sample", "src/App.jsx", "docs/readme.md"]) {
    assert.equal(isDeployableSourcePath(path), true, path);
  }
});

test("deployment artifacts are immutable, version-linked, private ZIP archives", async (t) => {
  const pool = getDatabasePool();
  const owner = randomUUID(), otherOwner = randomUUID(), project = randomUUID(), version = randomUUID();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { id: req.headers["x-test-owner"] }; next(); });
  app.use("/artifacts", deploymentArtifactsRouter);
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message, code: error.code }));
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const addUser = async (id) => pool.execute(
    "INSERT INTO users (id, email, email_normalized, full_name, status, email_verified_at) VALUES (?, ?, ?, 'Artifact test', 'active', CURRENT_TIMESTAMP(3))",
    [id, `${id}@artifact.test`, `${id}@artifact.test`],
  );
  await addUser(owner); await addUser(otherOwner);
  await pool.execute("INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'Project', ?, ?, JSON_OBJECT())", [project, owner, project]);
  await pool.execute("INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'ProjectVersion', ?, ?, JSON_OBJECT())", [version, owner, project]);
  await pool.execute(
    "INSERT INTO project_version_snapshots (version_id, project_id, owner_id, files) VALUES (?, ?, ?, CAST(? AS JSON))",
    [version, project, owner, JSON.stringify([
      { path: "index.html", content: "<h1>immutable</h1>" },
      { path: ".env", content: "SECRET=never-ship" },
      { path: ".env.example", content: "PUBLIC_URL=" },
      { path: "node_modules/ignored/index.js", content: "ignored" },
    ])],
  );
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool.execute("DELETE FROM users WHERE id IN (?, ?)", [owner, otherOwner]);
    await closeDatabasePool();
  });
  const call = async (path, method = "GET", body, who = owner) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/artifacts${path}`, {
      method, headers: { "content-type": "application/json", "x-test-owner": who },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return response;
  };
  const createdResponse = await call(`/projects/${project}`, "POST", { sourceVersionId: version });
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json();
  assert.equal(created.sourceVersionId, version);
  assert.equal(created.sha256, createHash("sha256").update(Buffer.from(await (await call(`/${created.id}/download`)).arrayBuffer())).digest("hex"));
  assert.equal((await call(`/projects/${project}`, "POST", { sourceVersionId: version })).status, 409);
  assert.equal((await call(`/${created.id}`, "GET", undefined, otherOwner)).status, 404);
  const download = await call(`/${created.id}/download`);
  assert.equal(download.status, 200);
  assert.equal(download.headers.get("content-type"), "application/zip");
  assert.equal(download.headers.get("cache-control"), "private, no-store");
  const [rows] = await pool.execute("SELECT archive, sha256, source_version_id FROM deployment_artifacts WHERE id = ? AND owner_id = ?", [created.id, owner]);
  assert.equal(rows[0].source_version_id, version);
  assert.equal(createHash("sha256").update(rows[0].archive).digest("hex"), rows[0].sha256);
  const archiveText = rows[0].archive.toString("utf8");
  assert.equal(archiveText.includes("never-ship"), false);
  assert.equal(archiveText.includes("ignored"), false);
  assert.equal(archiveText.includes("PUBLIC_URL="), true);
});
