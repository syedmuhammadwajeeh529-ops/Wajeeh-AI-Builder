import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getDatabasePool } from "../db.js";

const router = Router();
const providerKey = z.string().trim().min(2).max(60).regex(/^[a-z0-9][a-z0-9_-]*$/i);
const profileSchema = z.object({
  providerKey,
  name: z.string().trim().min(1).max(120),
  config: z.record(z.string(), z.unknown()).default({}).refine(
    (config) => Object.keys(config).every((key) => !/(secret|token|password|api.?key|credential|private.?key)/i.test(key)),
    "Credentials must be stored in the encrypted secrets manager, not deployment profile config",
  ),
}).strict();
const deploymentSchema = z.object({
  profileId: z.string().min(1).max(128).optional(),
  sourceVersionId: z.string().min(1).max(128).optional(),
}).strict();

const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const json = (value) => typeof value === "string" ? JSON.parse(value) : value;

async function ownedProject(db, projectId, ownerId) {
  const [rows] = await db.execute(
    "SELECT id FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ? LIMIT 1",
    [projectId, ownerId],
  );
  if (!rows.length) throw fail(404, "Project not found", "PROJECT_NOT_FOUND");
}

async function ownedProfile(db, profileId, projectId, ownerId) {
  const [rows] = await db.execute(
    "SELECT id, provider_key FROM deployment_profiles WHERE id = ? AND project_id = ? AND owner_id = ? LIMIT 1",
    [profileId, projectId, ownerId],
  );
  if (!rows.length) throw fail(404, "Deployment profile not found", "DEPLOYMENT_PROFILE_NOT_FOUND");
  return rows[0];
}

function profileRecord(row) {
  return { id: row.id, projectId: row.project_id, providerKey: row.provider_key, name: row.name,
    config: json(row.config), createdAt: row.created_at, updatedAt: row.updated_at };
}
function deploymentRecord(row) {
  return { id: row.id, projectId: row.project_id, profileId: row.profile_id,
    sourceVersionId: row.source_version_id, artifactId: row.artifact_id,
    rollbackOfDeploymentId: row.rollback_of_deployment_id || null,
    providerKey: row.provider_key, status: row.status,
    deploymentUrl: row.deployment_url, providerDeploymentId: row.provider_deployment_id, errorCode: row.error_code, errorMessage: row.error_message,
    createdAt: row.created_at, updatedAt: row.updated_at };
}

router.get("/projects/:projectId/profiles", async (req, res, next) => {
  try {
    const ownerId = String(req.user.id), projectId = String(req.params.projectId);
    await ownedProject(getDatabasePool(), projectId, ownerId);
    const [rows] = await getDatabasePool().execute(
      "SELECT * FROM deployment_profiles WHERE project_id = ? AND owner_id = ? ORDER BY updated_at DESC",
      [projectId, ownerId],
    );
    res.json({ items: rows.map(profileRecord) });
  } catch (error) { next(error); }
});

router.post("/projects/:projectId/profiles", async (req, res, next) => {
  try {
    const parsed = profileSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid deployment profile", code: "INVALID_DEPLOYMENT_PROFILE" });
    const ownerId = String(req.user.id), projectId = String(req.params.projectId);
    const db = getDatabasePool();
    await ownedProject(db, projectId, ownerId);
    const id = randomUUID(), { providerKey: key, name, config } = parsed.data;
    await db.execute(
      "INSERT INTO deployment_profiles (id, owner_id, project_id, provider_key, name, config) VALUES (?, ?, ?, ?, ?, CAST(? AS JSON))",
      [id, ownerId, projectId, key, name, JSON.stringify(config)],
    );
    const [rows] = await db.execute("SELECT * FROM deployment_profiles WHERE id = ? AND owner_id = ?", [id, ownerId]);
    res.status(201).json(profileRecord(rows[0]));
  } catch (error) { next(error); }
});

router.delete("/projects/:projectId/profiles/:profileId", async (req, res, next) => {
  try {
    const ownerId = String(req.user.id), projectId = String(req.params.projectId);
    const db = getDatabasePool();
    await ownedProject(db, projectId, ownerId);
    await ownedProfile(db, String(req.params.profileId), projectId, ownerId);
    await db.execute("DELETE FROM deployment_profiles WHERE id = ? AND project_id = ? AND owner_id = ?",
      [req.params.profileId, projectId, ownerId]);
    res.status(204).end();
  } catch (error) { next(error); }
});

router.get("/projects/:projectId", async (req, res, next) => {
  try {
    const ownerId = String(req.user.id), projectId = String(req.params.projectId), db = getDatabasePool();
    await ownedProject(db, projectId, ownerId);
    const [rows] = await db.execute(
      "SELECT * FROM deployments WHERE project_id = ? AND owner_id = ? ORDER BY created_at DESC LIMIT 100",
      [projectId, ownerId],
    );
    res.json({ items: rows.map(deploymentRecord) });
  } catch (error) { next(error); }
});

router.post("/projects/:projectId", async (req, res, next) => {
  try {
    const parsed = deploymentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid deployment request", code: "INVALID_DEPLOYMENT_REQUEST" });
    const ownerId = String(req.user.id), projectId = String(req.params.projectId), db = getDatabasePool();
    await ownedProject(db, projectId, ownerId);
    let profile = null;
    if (parsed.data.profileId) profile = await ownedProfile(db, parsed.data.profileId, projectId, ownerId);
    if (parsed.data.sourceVersionId) {
      const [versions] = await db.execute(
        "SELECT id FROM app_records WHERE entity = 'ProjectVersion' AND id = ? AND project_id = ? AND owner_id = ? LIMIT 1",
        [parsed.data.sourceVersionId, projectId, ownerId],
      );
      if (!versions.length) throw fail(404, "Project version not found", "PROJECT_VERSION_NOT_FOUND");
    }
    const id = randomUUID(), key = profile?.provider_key || "unconfigured";
    await db.execute(
      "INSERT INTO deployments (id, owner_id, project_id, profile_id, source_version_id, provider_key, status) VALUES (?, ?, ?, ?, ?, ?, 'draft')",
      [id, ownerId, projectId, profile?.id || null, parsed.data.sourceVersionId || null, key],
    );
    const [rows] = await db.execute("SELECT * FROM deployments WHERE id = ? AND owner_id = ?", [id, ownerId]);
    res.status(201).json(deploymentRecord(rows[0]));
  } catch (error) { next(error); }
});

router.get("/:deploymentId", async (req, res, next) => {
  try {
    const [rows] = await getDatabasePool().execute(
      "SELECT * FROM deployments WHERE id = ? AND owner_id = ? LIMIT 1",
      [String(req.params.deploymentId), String(req.user.id)],
    );
    if (!rows.length) return res.status(404).json({ error: "Deployment not found", code: "DEPLOYMENT_NOT_FOUND" });
    res.json(deploymentRecord(rows[0]));
  } catch (error) { next(error); }
});

export { deploymentSchema, profileSchema };
export default router;
