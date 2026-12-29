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

router.post("/:deploymentId/rollback", async (req, res, next) => {
  const db = getDatabasePool();
  const ownerId = String(req.user.id), targetDeploymentId = String(req.params.deploymentId);
  try {
    const [targets] = await db.execute(
      "SELECT id, project_id, profile_id, source_version_id, artifact_id, provider_key, status FROM deployments WHERE id = ? AND owner_id = ? LIMIT 1",
      [targetDeploymentId, ownerId],
    );
    if (!targets.length) {
      return res.status(404).json({ error: "Deployment not found.", code: "ROLLBACK_TARGET_NOT_FOUND" });
    }
    const target = targets[0];
    if (target.status !== "ready") {
      return res.status(409).json({ error: "Only a previously successful deployment can be used as a rollback target.", code: "ROLLBACK_TARGET_NOT_READY" });
    }
    if (!target.artifact_id) {
      return res.status(409).json({ error: "The rollback target has no saved immutable artifact.", code: "ROLLBACK_ARTIFACT_MISSING" });
    }
    const [profiles] = await db.execute(
      "SELECT id, provider_key FROM deployment_profiles WHERE id = ? AND project_id = ? AND owner_id = ? LIMIT 1",
      [target.profile_id, target.project_id, ownerId],
    );
    if (!profiles.length) {
      return res.status(409).json({ error: "The original deployment profile is no longer available.", code: "ROLLBACK_PROFILE_MISSING" });
    }
    const [artifacts] = await db.execute(
      "SELECT id, source_version_id FROM deployment_artifacts WHERE id = ? AND project_id = ? AND owner_id = ? LIMIT 1",
      [target.artifact_id, target.project_id, ownerId],
    );
    if (!artifacts.length || (target.source_version_id && target.source_version_id !== artifacts[0].source_version_id)) {
      return res.status(409).json({ error: "The saved rollback artifact is unavailable or does not match its source version.", code: "ROLLBACK_ARTIFACT_INVALID" });
    }
    const providerKey = String(profiles[0].provider_key || target.provider_key || "");
    if (providerKey !== "netlify") {
      return res.status(409).json({ error: "The target deployment provider does not support automated rollback.", code: "ROLLBACK_PROVIDER_UNSUPPORTED" });
    }

    const rollbackId = randomUUID();
    await db.execute(
      `INSERT INTO deployments
       (id, owner_id, project_id, profile_id, source_version_id, artifact_id,
        rollback_of_deployment_id, provider_key, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued')`,
      [rollbackId, ownerId, target.project_id, target.profile_id, target.source_version_id,
        target.artifact_id, target.id, providerKey],
    );
    await db.execute(
      "INSERT INTO deployment_logs (id, deployment_id, owner_id, project_id, level, message) VALUES (?, ?, ?, ?, 'info', ?)",
      [randomUUID(), rollbackId, ownerId, target.project_id, `Rollback created from deployment ${target.id}.`],
    );
    const result = await executeDeployment(rollbackId, ownerId);
    return res.status(201).json({ ...result, rollbackOfDeploymentId: target.id });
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
