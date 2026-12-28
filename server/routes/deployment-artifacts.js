import { Router } from "express";
import { getDatabasePool } from "../db.js";
import { createDeploymentArtifact, deploymentArtifactMetadata } from "../deployments/artifacts.js";

const router = Router();

async function assertOwnedProject(projectId, ownerId) {
  const [rows] = await getDatabasePool().execute(
    "SELECT id FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ? LIMIT 1",
    [projectId, ownerId],
  );
  if (!rows.length) throw Object.assign(new Error("Project not found"), { status: 404, code: "PROJECT_NOT_FOUND" });
}

router.get("/projects/:projectId", async (req, res, next) => {
  try {
    const ownerId = String(req.user.id), projectId = String(req.params.projectId);
    await assertOwnedProject(projectId, ownerId);
    const [rows] = await getDatabasePool().execute(
      "SELECT id, project_id, source_version_id, sha256, byte_size, file_count, created_at FROM deployment_artifacts WHERE project_id = ? AND owner_id = ? ORDER BY created_at DESC",
      [projectId, ownerId],
    );
    res.json({ items: rows.map(deploymentArtifactMetadata) });
  } catch (error) { next(error); }
});

router.post("/projects/:projectId", async (req, res, next) => {
  try {
    const sourceVersionId = req.body?.sourceVersionId;
    if (typeof sourceVersionId !== "string" || !sourceVersionId || sourceVersionId.length > 128) {
      return res.status(400).json({ error: "A valid sourceVersionId is required.", code: "SOURCE_VERSION_REQUIRED" });
    }
    const ownerId = String(req.user.id), projectId = String(req.params.projectId);
    await assertOwnedProject(projectId, ownerId);
    const artifact = await createDeploymentArtifact(ownerId, projectId, sourceVersionId);
    res.status(201).json(artifact);
  } catch (error) { next(error); }
});

router.get("/:artifactId", async (req, res, next) => {
  try {
    const [rows] = await getDatabasePool().execute(
      "SELECT id, project_id, source_version_id, sha256, byte_size, file_count, created_at FROM deployment_artifacts WHERE id = ? AND owner_id = ? LIMIT 1",
      [String(req.params.artifactId), String(req.user.id)],
    );
    if (!rows.length) return res.status(404).json({ error: "Deployment artifact not found.", code: "ARTIFACT_NOT_FOUND" });
    res.json(deploymentArtifactMetadata(rows[0]));
  } catch (error) { next(error); }
});

router.get("/:artifactId/download", async (req, res, next) => {
  try {
    const [rows] = await getDatabasePool().execute(
      "SELECT id, sha256, archive FROM deployment_artifacts WHERE id = ? AND owner_id = ? LIMIT 1",
      [String(req.params.artifactId), String(req.user.id)],
    );
    if (!rows.length) return res.status(404).json({ error: "Deployment artifact not found.", code: "ARTIFACT_NOT_FOUND" });
    const archive = Buffer.from(rows[0].archive);
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="deployment-${rows[0].id}.zip"`);
    res.setHeader("Content-Length", archive.length);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Artifact-SHA256", rows[0].sha256);
    res.send(archive);
  } catch (error) { next(error); }
});

export default router;
