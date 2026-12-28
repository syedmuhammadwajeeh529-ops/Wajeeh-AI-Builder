import { Router } from "express";
import { randomUUID } from "node:crypto";
import { getDatabasePool } from "../db.js";
import { executeDeployment } from "../deployments/execution.js";

const router = Router();

router.post("/:deploymentId/execute", async (req, res, next) => {
  const db = getDatabasePool();
  const ownerId = String(req.user.id), deploymentId = String(req.params.deploymentId);
  try {
    const [deployments] = await db.execute(
      "SELECT id, owner_id, project_id, source_version_id, status FROM deployments WHERE id = ? AND owner_id = ? LIMIT 1",
      [deploymentId, ownerId],
    );
    if (!deployments.length) return res.status(404).json({ error: "Deployment not found.", code: "DEPLOYMENT_NOT_FOUND" });
    if (!["draft", "failed"].includes(deployments[0].status)) {
      return res.status(409).json({ error: "Only draft or failed deployments can be executed.", code: "DEPLOYMENT_STATE_CONFLICT" });
    }
    const artifactId = req.body?.artifactId;
    if (typeof artifactId !== "string" || !artifactId || artifactId.length > 128) {
      return res.status(400).json({ error: "A valid artifactId is required.", code: "DEPLOYMENT_ARTIFACT_REQUIRED" });
    }
    const [artifacts] = await db.execute(
      "SELECT id, source_version_id FROM deployment_artifacts WHERE id = ? AND project_id = ? AND owner_id = ? LIMIT 1",
      [artifactId, deployments[0].project_id, ownerId],
    );
    if (!artifacts.length) return res.status(404).json({ error: "Deployment artifact not found.", code: "ARTIFACT_NOT_FOUND" });
    if (deployments[0].source_version_id && deployments[0].source_version_id !== artifacts[0].source_version_id) {
      return res.status(409).json({ error: "Artifact version does not match the deployment source version.", code: "DEPLOYMENT_ARTIFACT_MISMATCH" });
    }
    await db.execute(
      "UPDATE deployments SET artifact_id = ?, source_version_id = ?, status = 'queued', error_code = NULL, error_message = NULL WHERE id = ? AND owner_id = ?",
      [artifactId, artifacts[0].source_version_id, deploymentId, ownerId],
    );
    await db.execute(
      "INSERT INTO deployment_logs (id, deployment_id, owner_id, project_id, level, message) VALUES (?, ?, ?, ?, 'info', 'Deployment queued.')",
      [randomUUID(), deploymentId, ownerId, deployments[0].project_id],
    );
    const result = await executeDeployment(deploymentId, ownerId);
    return res.json(result);
  } catch (error) { return next(error); }
});

router.get("/:deploymentId/logs", async (req, res, next) => {
  try {
    const ownerId = String(req.user.id), deploymentId = String(req.params.deploymentId);
    const [deployments] = await getDatabasePool().execute(
      "SELECT id FROM deployments WHERE id = ? AND owner_id = ? LIMIT 1", [deploymentId, ownerId],
    );
    if (!deployments.length) return res.status(404).json({ error: "Deployment not found.", code: "DEPLOYMENT_NOT_FOUND" });
    const [rows] = await getDatabasePool().execute(
      "SELECT level, message, created_at FROM deployment_logs WHERE deployment_id = ? AND owner_id = ? ORDER BY created_at ASC LIMIT 200",
      [deploymentId, ownerId],
    );
    res.json({ items: rows });
  } catch (error) { next(error); }
});

export default router;
