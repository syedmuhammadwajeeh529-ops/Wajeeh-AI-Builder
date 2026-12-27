import { Router } from "express";
import { randomUUID } from "node:crypto";
import { getDatabasePool } from "../db.js";

const router = Router();
const parse = (value) => typeof value === "string" ? JSON.parse(value) : value;
const fail = (status, message) => Object.assign(new Error(message), { status });

async function projectForUpdate(db, projectId, ownerId) {
  const [rows] = await db.execute(
    "SELECT data FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ? FOR UPDATE",
    [projectId, ownerId],
  );
  if (!rows.length) throw fail(404, "Project not found");
  return parse(rows[0].data);
}

async function filesForProject(db, projectId, ownerId) {
  const [rows] = await db.execute(
    "SELECT data FROM app_records WHERE entity = 'ProjectFile' AND project_id = ? AND owner_id = ? ORDER BY id",
    [projectId, ownerId],
  );
  return rows.map((row) => parse(row.data));
}

async function saveSnapshot(db, projectId, ownerId, project, files, details) {
  const version = (Number(project.version) || 0) + 1;
  const id = randomUUID();
  const metadata = {
    project_id: projectId, version_number: version,
    label: String(details.label || "Snapshot").slice(0, 120),
    summary: String(details.summary || "").slice(0, 2000),
    changed_files: Array.isArray(details.changedFiles) ? details.changedFiles.slice(0, 40).map(String) : [],
    files_count: files.length, source: String(details.source || "manual").slice(0, 40),
  };
  await db.execute(
    "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'ProjectVersion', ?, ?, CAST(? AS JSON))",
    [id, ownerId, projectId, JSON.stringify(metadata)],
  );
  await db.execute(
    "INSERT INTO project_version_snapshots (version_id, project_id, owner_id, files) VALUES (?, ?, ?, CAST(? AS JSON))",
    [id, projectId, ownerId, JSON.stringify(files)],
  );
  await db.execute(
    "UPDATE app_records SET data = JSON_SET(data, '$.version', ?) WHERE entity = 'Project' AND id = ? AND owner_id = ?",
    [version, projectId, ownerId],
  );
  return { id, version_number: version };
}

router.post("/", async (req, res, next) => {
  const { action, projectId, versionId, details = {} } = req.body || {};
  const ownerId = String(req.user.id);
  if (typeof projectId !== "string" || !projectId || projectId.length > 128) {
    return res.status(400).json({ error: "Invalid project" });
  }
  const db = await getDatabasePool().getConnection();
  try {
    await db.beginTransaction();
    const project = await projectForUpdate(db, projectId, ownerId);
    let result;
    if (action === "snapshot") {
      const files = await filesForProject(db, projectId, ownerId);
      result = await saveSnapshot(db, projectId, ownerId, project, files, details);
    } else if (action === "preview" || action === "restore" || action === "compare") {
      if (typeof versionId !== "string" || !versionId || versionId.length > 128) throw fail(400, "Invalid version");
      const [rows] = await db.execute(
        "SELECT files FROM project_version_snapshots WHERE version_id = ? AND project_id = ? AND owner_id = ?",
        [versionId, projectId, ownerId],
      );
      if (!rows.length) throw fail(404, "This version has no saved snapshot");
      const files = parse(rows[0].files);
      if (!Array.isArray(files)) throw fail(500, "Invalid snapshot");
      if (action === "preview") {
        result = { files };
      } else if (action === "compare") {
        const { compareVersionId } = req.body || {};
        if (typeof compareVersionId !== "string" || !compareVersionId || compareVersionId.length > 128 || compareVersionId === versionId) {
          throw fail(400, "Choose two different versions to compare");
        }
        const [otherRows] = await db.execute(
          "SELECT files FROM project_version_snapshots WHERE version_id = ? AND project_id = ? AND owner_id = ?",
          [compareVersionId, projectId, ownerId],
        );
        if (!otherRows.length) throw fail(404, "The other version has no saved snapshot");
        const otherFiles = parse(otherRows[0].files);
        if (!Array.isArray(otherFiles)) throw fail(500, "Invalid snapshot");
        result = { files, compareFiles: otherFiles };
      } else {
        // Preserve the current state before replacing it, in the same transaction.
        const current = await filesForProject(db, projectId, ownerId);
        const backup = await saveSnapshot(db, projectId, ownerId, project, current, {
          label: "Before restore", source: "restore",
        });
        await db.execute("DELETE FROM app_records WHERE entity = 'ProjectFile' AND project_id = ? AND owner_id = ?", [projectId, ownerId]);
        for (const file of files) {
          await db.execute(
            "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'ProjectFile', ?, ?, CAST(? AS JSON))",
            [randomUUID(), ownerId, projectId, JSON.stringify({ ...file, project_id: projectId })],
          );
        }
        await db.execute(
          "UPDATE app_records SET data = JSON_SET(data, '$.file_count', ?) WHERE entity = 'Project' AND id = ? AND owner_id = ?",
          [files.length, projectId, ownerId],
        );
        result = { restored: true, backupVersion: backup.version_number };
      }
    } else {
      throw fail(400, "Unsupported version action");
    }
    await db.commit();
    res.json(result);
  } catch (error) {
    await db.rollback();
    next(error);
  } finally {
    db.release();
  }
});

export default router;
