import { Router } from "express";
import { randomUUID } from "node:crypto";
import { getDatabasePool } from "../db.js";
import { executeDeployment } from "../deployments/execution.js";

const router = Router();

router.post("/:deploymentId/rollback", async (req, res, next) => {
  const db = getDatabasePool();
  const ownerId = String(req.user.id), targetDeploymentId = String(req.params.deploymentId);
  try {
    const [targets] = await db.execute(
      `SELECT d.id, d.owner_id, d.project_id, d.profile_id, d.source_version_id,
              d.artifact_id, d.provider_key, d.status, p.provider_key AS profile_provider_key
       FROM deployments d
       INNER JOIN deployment_profiles p
         ON p.id = d.profile_id AND p.project_id = d.project_id AND p.owner_id = d.owner_id
       INNER JOIN deployment_artifacts a
         ON a.id = d.artifact_id AND a.project_id = d.project_id AND a.owner_id = d.owner_id
       WHERE d.id = ? AND d.owner_id = ? LIMIT 1`,
      [targetDeploymentId, ownerId],
    );
    if (!targets.length) {
      return res.status(404).json({ error: "Successful deployment with a saved artifact not found.", code: "ROLLBACK_TARGET_NOT_FOUND" });
    }
    const target = targets[0];
    if (target.status !== "ready") {
      return res.status(409).json({ error: "Only a previously successful deployment can be used as a rollback target.", code: "ROLLBACK_TARGET_NOT_READY" });
    }
    const providerKey = String(target.profile_provider_key || target.provider_key || "");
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
  } catch (error) {
    return next(error);
  }
});

export default router;
