import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import diagnosticsRouter from "../routes/diagnostics.js";

function hash(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

test("AI repair proposals apply only against their original files and a matching backup snapshot", async (t) => {
  const pool = getDatabasePool();
  const owner = randomUUID();
  const otherOwner = randomUUID();
  const project = randomUUID();
  const file = randomUUID();
  const backupVersion = randomUUID();
  const proposal = randomUUID();
  const staleProposal = randomUUID();
  const staleBackupVersion = randomUUID();
  const original = "export const broken = ;";
  const fixed = "export const ready = true;";
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { id: req.headers["x-test-owner"] }; next(); });
  app.use("/diagnostics", diagnosticsRouter);
  app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: err.message, code: err.code }));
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
    [project, owner, project, JSON.stringify({ name: "Repair test", version: 1 })],
  );
  await pool.execute(
    "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'ProjectFile', ?, ?, CAST(? AS JSON))",
    [file, owner, project, JSON.stringify({ project_id: project, path: "src/app.js", content: original })],
  );
  const backupFiles = [{ path: "src/app.js", content: original }];
  await pool.execute(
    "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'ProjectVersion', ?, ?, CAST(? AS JSON))",
    [backupVersion, owner, project, JSON.stringify({ project_id: project, version_number: 2, source: "ai-repair" })],
  );
  await pool.execute(
    "INSERT INTO project_version_snapshots (version_id, project_id, owner_id, files) VALUES (?, ?, ?, CAST(? AS JSON))",
    [backupVersion, project, owner, JSON.stringify(backupFiles)],
  );
  await pool.execute("UPDATE app_records SET data = JSON_SET(data, '$.version', 2) WHERE entity = 'Project' AND id = ? AND owner_id = ?", [project, owner]);
  await pool.execute(
    "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'ProjectRepairProposal', ?, ?, CAST(? AS JSON))",
    [proposal, owner, project, JSON.stringify({
      project_id: project,
      status: "pending",
      summary: "Fix the syntax error.",
      changes: [{ file_id: file, path: "src/app.js", base_hash: hash(original), proposed_content: fixed, reason: "Close the incomplete expression." }],
    })],
  );

  const call = async (proposalId, backupVersionId, who = owner) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/diagnostics/${project}/repair/apply`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-owner": who },
      body: JSON.stringify({ proposalId, backupVersionId }),
    });
    return { status: response.status, body: await response.json() };
  };

  assert.equal((await call(proposal, backupVersion, otherOwner)).status, 404);
  const applied = await call(proposal, backupVersion);
  assert.equal(applied.status, 200);
  assert.equal(applied.body.applied, true);
  assert.deepEqual(applied.body.paths, ["src/app.js"]);
  assert.equal(applied.body.version.version_number, 3);
  const [afterSnapshotRows] = await pool.execute("SELECT files FROM project_version_snapshots WHERE version_id = ? AND owner_id = ?", [applied.body.version.id, owner]);
  assert.equal(afterSnapshotRows[0].files[0].content, fixed);
  const [updatedRows] = await pool.execute(
    "SELECT data FROM app_records WHERE entity = 'ProjectFile' AND id = ? AND owner_id = ?",
    [file, owner],
  );
  assert.equal(updatedRows[0].data.content, fixed);

  const current = "export const concurrent = true;";
  await pool.execute(
    "UPDATE app_records SET data = CAST(? AS JSON) WHERE entity = 'ProjectFile' AND id = ? AND owner_id = ?",
    [JSON.stringify({ project_id: project, path: "src/app.js", content: current }), file, owner],
  );
  await pool.execute(
    "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'ProjectVersion', ?, ?, CAST(? AS JSON))",
    [staleBackupVersion, owner, project, JSON.stringify({ project_id: project, version_number: 4, source: "ai-repair" })],
  );
  await pool.execute(
    "INSERT INTO project_version_snapshots (version_id, project_id, owner_id, files) VALUES (?, ?, ?, CAST(? AS JSON))",
    [staleBackupVersion, project, owner, JSON.stringify([{ path: "src/app.js", content: fixed }])],
  );
  await pool.execute("UPDATE app_records SET data = JSON_SET(data, '$.version', 4) WHERE entity = 'Project' AND id = ? AND owner_id = ?", [project, owner]);
  await pool.execute(
    "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'ProjectRepairProposal', ?, ?, CAST(? AS JSON))",
    [staleProposal, owner, project, JSON.stringify({
      project_id: project,
      status: "pending",
      summary: "Stale proposal.",
      changes: [{ file_id: file, path: "src/app.js", base_hash: hash(fixed), proposed_content: "export const stale = true;", reason: "Stale change." }],
    })],
  );
  const conflict = await call(staleProposal, staleBackupVersion);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.code, "REPAIR_FILE_CONFLICT");
});
