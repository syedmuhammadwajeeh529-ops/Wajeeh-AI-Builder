import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import versionsRouter from "../routes/versions.js";

test("project snapshots restore files and preserve a backup", async (t) => {
  const pool = getDatabasePool();
  const owner = randomUUID();
  const project = randomUUID();
  const file = randomUUID();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { id: req.headers["x-test-owner"] }; next(); });
  app.use("/versions", versionsRouter);
  app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: err.message }));
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool.execute("DELETE FROM project_version_snapshots WHERE owner_id = ?", [owner]);
    await pool.execute("DELETE FROM app_records WHERE owner_id = ?", [owner]);
    await closeDatabasePool();
  });
  await pool.execute(
    "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'Project', ?, ?, CAST(? AS JSON))",
    [project, owner, project, JSON.stringify({ version: 0 })],
  );
  await pool.execute(
    "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'ProjectFile', ?, ?, CAST(? AS JSON))",
    [file, owner, project, JSON.stringify({ project_id: project, path: "index.html", content: "first" })],
  );
  const call = async (action, versionId, who = owner, compareVersionId) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/versions`, {
      method: "POST", headers: { "content-type": "application/json", "x-test-owner": who },
      body: JSON.stringify({ action, projectId: project, versionId, compareVersionId }),
    });
    return { status: response.status, body: await response.json() };
  };
  const first = await call("snapshot");
  assert.equal(first.status, 200);
  assert.equal(first.body.version_number, 1);
  assert.equal((await call("preview", first.body.id, randomUUID())).status, 404);
  assert.equal((await call("preview", first.body.id)).body.files[0].content, "first");
  await pool.execute("UPDATE app_records SET data = CAST(? AS JSON) WHERE entity = 'ProjectFile' AND id = ?", [
    JSON.stringify({ project_id: project, path: "index.html", content: "second" }), file,
  ]);
  const addedFile = randomUUID();
  await pool.execute(
    "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'ProjectFile', ?, ?, CAST(? AS JSON))",
    [addedFile, owner, project, JSON.stringify({ project_id: project, path: "new.js", content: "export const added = true;" })],
  );
  const second = await call("snapshot");
  assert.equal(second.body.version_number, 2);
  const comparison = await call("compare", second.body.id, owner, first.body.id);
  assert.equal(comparison.status, 200);
  assert.equal(comparison.body.files.find((item) => item.path === "index.html").content, "second");
  assert.equal(comparison.body.compareFiles.find((item) => item.path === "index.html").content, "first");
  assert.equal(comparison.body.files.some((item) => item.path === "new.js"), true);
  assert.equal((await call("compare", second.body.id, randomUUID(), first.body.id)).status, 404);
  const restored = await call("restore", first.body.id);
  assert.equal(restored.status, 200);
  assert.equal(restored.body.backupVersion, 3);
  const [rows] = await pool.execute("SELECT data FROM app_records WHERE entity = 'ProjectFile' AND project_id = ? AND owner_id = ?", [project, owner]);
  assert.equal(rows.find((row) => row.data.path === "index.html").data.content, "first");
  assert.equal(rows.some((row) => row.data.path === "new.js"), false);
  const [backups] = await pool.execute("SELECT snapshots.files FROM project_version_snapshots AS snapshots JOIN app_records AS versions ON versions.id = snapshots.version_id WHERE snapshots.project_id = ? AND snapshots.owner_id = ? AND JSON_UNQUOTE(JSON_EXTRACT(versions.data, '$.source')) = 'restore'", [project, owner]);
  assert.equal(backups[0].files.find((item) => item.path === "index.html").content, "second");
});
