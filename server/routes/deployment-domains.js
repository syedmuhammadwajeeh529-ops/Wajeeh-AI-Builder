import { Router } from "express";
import { getDatabasePool } from "../db.js";
import { createDeploymentDomain, removeDeploymentDomain, verifyDeploymentDomain } from "../deployments/domains.js";

const router = Router();

router.get("/:deploymentId/domains", async (req, res, next) => {
  try {
    const ownerId = String(req.user.id), deploymentId = String(req.params.deploymentId);
    const [deployments] = await getDatabasePool().execute(
      "SELECT id FROM deployments WHERE id = ? AND owner_id = ? LIMIT 1", [deploymentId, ownerId],
    );
    if (!deployments.length) return res.status(404).json({ error: "Deployment not found.", code: "DEPLOYMENT_NOT_FOUND" });
    const [rows] = await getDatabasePool().execute(
      "SELECT id, domain, record_type, status, dns_instructions, ssl_enabled, created_at, updated_at FROM deployment_domains WHERE deployment_id = ? AND owner_id = ? ORDER BY created_at DESC",
      [deploymentId, ownerId],
    );
    res.json({ items: rows.map((row) => ({
      id: row.id, domain: row.domain, recordType: row.record_type, status: row.status,
      dnsInstructions: typeof row.dns_instructions === "string" ? JSON.parse(row.dns_instructions) : row.dns_instructions,
      sslEnabled: Boolean(row.ssl_enabled), createdAt: row.created_at, updatedAt: row.updated_at,
    })) });
  } catch (error) { next(error); }
});

router.post("/:deploymentId/domains", async (req, res, next) => {
  try {
    const { domain, recordType, challengeHost } = req.body || {};
    if (typeof domain !== "string" || (recordType !== undefined && !["apex", "subdomain"].includes(recordType)) ||
        (challengeHost !== undefined && typeof challengeHost !== "string")) {
      return res.status(400).json({ error: "Invalid custom domain request.", code: "INVALID_DOMAIN_REQUEST" });
    }
    const result = await createDeploymentDomain(String(req.params.deploymentId), String(req.user.id), { domain, recordType, challengeHost });
    res.status(201).json(result);
  } catch (error) { next(error); }
});

router.post("/:deploymentId/domains/:domainId/verify", async (req, res, next) => {
  try {
    const result = await verifyDeploymentDomain(String(req.params.deploymentId), String(req.user.id), String(req.params.domainId));
    res.status(result.status === "active" ? 200 : 202).json(result);
  } catch (error) { next(error); }
});

router.delete("/:deploymentId/domains/:domainId", async (req, res, next) => {
  try {
    res.json(await removeDeploymentDomain(String(req.params.deploymentId), String(req.user.id), String(req.params.domainId)));
  } catch (error) { next(error); }
});

export default router;
