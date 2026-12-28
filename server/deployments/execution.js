import { randomUUID } from "node:crypto";
import { getDatabasePool } from "../db.js";
import { decryptDeploymentSecret } from "./environment-secrets.js";
import { deployToNetlify } from "./netlify.js";

async function addDeploymentLog(db, deployment, level, message) {
  await db.execute(
    "INSERT INTO deployment_logs (id, deployment_id, owner_id, project_id, level, message) VALUES (?, ?, ?, ?, ?, ?)",
    [randomUUID(), deployment.id, deployment.owner_id, deployment.project_id, level, String(message).slice(0, 1000)],
  );
}

export async function executeDeployment(deploymentId, ownerId) {
  const db = getDatabasePool();
  const [rows] = await db.execute(
    `SELECT d.*, p.provider_key AS profile_provider_key, p.config AS profile_config
     FROM deployments d
     LEFT JOIN deployment_profiles p ON p.id = d.profile_id AND p.project_id = d.project_id AND p.owner_id = d.owner_id
     WHERE d.id = ? AND d.owner_id = ? LIMIT 1`,
    [deploymentId, ownerId],
  );
  if (!rows.length) throw Object.assign(new Error("Deployment not found."), { status: 404, code: "DEPLOYMENT_NOT_FOUND" });
  const deployment = rows[0];
  if (!deployment.artifact_id) throw Object.assign(new Error("Select a saved immutable build artifact before deploying."), { status: 400, code: "DEPLOYMENT_ARTIFACT_REQUIRED" });
  if (deployment.status !== "queued") throw Object.assign(new Error("This deployment is not queued for execution."), { status: 409, code: "DEPLOYMENT_NOT_QUEUED" });

  const [artifacts] = await db.execute(
    "SELECT archive, source_version_id FROM deployment_artifacts WHERE id = ? AND project_id = ? AND owner_id = ? LIMIT 1",
    [deployment.artifact_id, deployment.project_id, ownerId],
  );
  if (!artifacts.length || (deployment.source_version_id && deployment.source_version_id !== artifacts[0].source_version_id)) {
    throw Object.assign(new Error("The selected artifact does not belong to this deployment source version."), { status: 409, code: "DEPLOYMENT_ARTIFACT_MISMATCH" });
  }

  const providerKey = String(deployment.profile_provider_key || deployment.provider_key || "");
  if (providerKey !== "netlify") {
    throw Object.assign(new Error("This deployment provider is not supported yet. Netlify is currently supported."), { status: 400, code: "DEPLOYMENT_PROVIDER_UNSUPPORTED" });
  }
  const config = typeof deployment.profile_config === "string" ? JSON.parse(deployment.profile_config) : deployment.profile_config;
  const [secrets] = await db.execute(
    "SELECT nonce, ciphertext, auth_tag, key_version FROM deployment_environment_secrets WHERE owner_id = ? AND project_id = ? AND secret_name = 'NETLIFY_AUTH_TOKEN' LIMIT 1",
    [ownerId, deployment.project_id],
  );
  if (!secrets.length) throw Object.assign(new Error("Add the NETLIFY_AUTH_TOKEN project secret before deploying."), { status: 400, code: "NETLIFY_TOKEN_MISSING" });
  const token = decryptDeploymentSecret(secrets[0], ownerId, deployment.project_id, "NETLIFY_AUTH_TOKEN");

  await db.execute("UPDATE deployments SET status = 'deploying', error_code = NULL, error_message = NULL WHERE id = ? AND owner_id = ?", [deploymentId, ownerId]);
  await addDeploymentLog(db, deployment, "info", "Deployment execution started.");
  try {
    const result = await deployToNetlify({
      siteId: config?.siteId,
      token,
      archive: Buffer.from(artifacts[0].archive),
      onProgress: (message) => addDeploymentLog(db, deployment, "info", message),
    });
    await db.execute(
      "UPDATE deployments SET status = 'ready', provider_deployment_id = ?, deployment_url = ? WHERE id = ? AND owner_id = ?",
      [result.providerDeploymentId, result.deploymentUrl, deploymentId, ownerId],
    );
    await addDeploymentLog(db, deployment, "info", "Netlify confirmed the deployment is ready.");
    return { id: deploymentId, status: "ready", providerDeploymentId: result.providerDeploymentId, deploymentUrl: result.deploymentUrl };
  } catch (error) {
    const code = String(error.code || "DEPLOYMENT_FAILED").slice(0, 100);
    const safeMessage = error.status && error.status < 500
      ? error.message
      : "Deployment failed. Review the deployment logs and provider status.";
    await db.execute(
      "UPDATE deployments SET status = 'failed', error_code = ?, error_message = ? WHERE id = ? AND owner_id = ?",
      [code, safeMessage.slice(0, 1000), deploymentId, ownerId],
    );
    await addDeploymentLog(db, deployment, "error", safeMessage);
    throw error;
  }
}
