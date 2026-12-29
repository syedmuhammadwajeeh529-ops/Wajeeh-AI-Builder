import { Router } from "express";
import { z } from "zod";
import { getDatabasePool } from "../db.js";
import { deleteDeploymentSecret, listDeploymentSecretMetadata, saveDeploymentSecret } from "../deployments/environment-secrets.js";

const router = Router();
const secretName = z.string().min(1).max(128).regex(/^[A-Z_][A-Z0-9_]*$/, "Use uppercase environment-variable names.").refine((name) => !name.startsWith("VITE_"), "VITE_ variables are exposed to browser code and cannot be stored as deployment secrets.");
const secretValue = z.string().min(1).max(65536).refine((value) => ![...value].some((character) => {
  const code = character.charCodeAt(0);
  return code === 0 || code === 10 || code === 13;
}), "Secret values cannot contain null or newline characters.");

const fail = (status, message, code) => Object.assign(new Error(message), { status, code });

async function requireOwnedProject(projectId, ownerId) {
  const [rows] = await getDatabasePool().execute(
    "SELECT id FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ? LIMIT 1",
    [projectId, ownerId],
  );
  if (!rows.length) throw fail(404, "Project not found", "PROJECT_NOT_FOUND");
}

router.get("/projects/:projectId", async (req, res, next) => {
  try {
    const ownerId = String(req.user.id), projectId = String(req.params.projectId);
    await requireOwnedProject(projectId, ownerId);
    res.json({ items: await listDeploymentSecretMetadata(ownerId, projectId) });
  } catch (error) { next(error); }
});

router.put("/projects/:projectId/:name", async (req, res, next) => {
  try {
    const parsedName = secretName.safeParse(req.params.name);
    const parsedValue = z.object({ value: secretValue }).strict().safeParse(req.body);
    if (!parsedName.success || !parsedValue.success) {
      return res.status(400).json({ error: "Invalid environment secret", code: "INVALID_DEPLOYMENT_SECRET" });
    }
    const ownerId = String(req.user.id), projectId = String(req.params.projectId);
    await requireOwnedProject(projectId, ownerId);
    await saveDeploymentSecret(ownerId, projectId, parsedName.data, parsedValue.data.value);
    res.status(200).json({ name: parsedName.data, configured: true, masked: true });
  } catch (error) { next(error); }
});

router.delete("/projects/:projectId/:name", async (req, res, next) => {
  try {
    const parsedName = secretName.safeParse(req.params.name);
    if (!parsedName.success) return res.status(400).json({ error: "Invalid environment secret name", code: "INVALID_DEPLOYMENT_SECRET_NAME" });
    const ownerId = String(req.user.id), projectId = String(req.params.projectId);
    await requireOwnedProject(projectId, ownerId);
    const removed = await deleteDeploymentSecret(ownerId, projectId, parsedName.data);
    res.json({ removed });
  } catch (error) { next(error); }
});

export { secretName, secretValue };
export default router;
