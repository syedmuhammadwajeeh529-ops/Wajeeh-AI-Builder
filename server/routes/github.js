import { randomUUID } from "node:crypto";
import { Router } from "express";
import { getDatabasePool } from "../db.js";
import { deleteUserProviderCredential, getUserProviderCredentials, saveUserProviderCredential, listUserProviderCredentialStatuses } from "../ai/provider-secrets.js";
import { isDeployableSourcePath } from "../deployments/artifacts.js";

const router = Router();
const PUSH_LIMIT = 10;
const WINDOW_DAYS = 7;
const API = "https://api.github.com";
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const json = (value) => typeof value === "string" ? JSON.parse(value) : value;

export function validToken(value) {
  return typeof value === "string" && value.trim().length >= 20 && value.trim().length <= 4096 && !/[\u0000-\u001f\u007f]/.test(value);
}
function validRepo(value) {
  return typeof value === "string" && /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(value);
}
function validBranch(value) {
  return typeof value === "string" && value.length <= 240 && /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(value) && !value.includes("..") && !value.endsWith("/") && !value.includes("//");
}
async function github(token, path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    signal: AbortSignal.timeout(20000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const status = response.status === 401 ? 401 : response.status === 403 ? 403 : response.status === 404 ? 404 : 502;
    throw fail(status, status === 401 ? "GitHub rejected this token. Check that it is valid." : status === 403 ? "GitHub denied this operation. Confirm the token has repository Contents read and write access." : status === 404 ? "The GitHub repository or branch was not found, or the token cannot access it." : "GitHub could not complete the operation.", "GITHUB_API_ERROR");
  }
  return body;
}
async function tokenFor(ownerId) {
  const credentials = await getUserProviderCredentials(ownerId);
  if (!credentials.github) throw fail(409, "Connect GitHub before pushing a project.", "GITHUB_NOT_CONNECTED");
  return credentials.github;
}
async function projectFiles(db, projectId, ownerId) {
  const [projects] = await db.execute(
    "SELECT id FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ? LIMIT 1",
    [projectId, ownerId],
  );
  if (!projects.length) throw fail(404, "Project not found.", "PROJECT_NOT_FOUND");
  const [rows] = await db.execute(
    "SELECT data FROM app_records WHERE entity = 'ProjectFile' AND project_id = ? AND owner_id = ? ORDER BY id",
    [projectId, ownerId],
  );
  const files = rows.map((row) => json(row.data))
    .filter((file) => file?.kind !== "folder" && typeof file?.path === "string" && typeof file?.content === "string" && isDeployableSourcePath(file.path))
    .map((file) => ({ path: file.path, content: file.content }))
    .sort((a, b) => a.path.localeCompare(b.path, "en"));
  if (!files.length) throw fail(422, "This project has no safe source files to push.", "GITHUB_EMPTY_PROJECT");
  if (files.length > 1000 || files.reduce((sum, file) => sum + Buffer.byteLength(file.content, "utf8"), 0) > 50 * 1024 * 1024) {
    throw fail(413, "Project source exceeds the GitHub push size limit.", "GITHUB_PROJECT_TOO_LARGE");
  }
  return files;
}
async function reservePush(ownerId, projectId, repository, branch) {
  const db = await getDatabasePool().getConnection();
  const id = randomUUID();
  try {
    await db.beginTransaction();
    await db.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", [ownerId]);
    const [rows] = await db.execute(
      "SELECT COUNT(*) AS used FROM github_push_attempts WHERE owner_id = ? AND status IN ('pending', 'successful') AND created_at >= DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 7 DAY)",
      [ownerId],
    );
    const used = Number(rows[0]?.used || 0);
    if (used >= PUSH_LIMIT) throw fail(429, "You have used all 10 GitHub pushes in the rolling 7-day window.", "GITHUB_PUSH_LIMIT");
    await db.execute(
      "INSERT INTO github_push_attempts (id, owner_id, project_id, repository_full_name, branch_name, status) VALUES (?, ?, ?, ?, ?, 'pending')",
      [id, ownerId, projectId, repository, branch],
    );
    await db.commit();
    return { id, used: used + 1 };
  } catch (error) {
    await db.rollback();
    throw error;
  } finally { db.release(); }
}
async function finishPush(id, status, commitSha = null, errorCode = null) {
  await getDatabasePool().execute(
    "UPDATE github_push_attempts SET status = ?, commit_sha = ?, error_code = ?, completed_at = CURRENT_TIMESTAMP(3) WHERE id = ? AND status = 'pending'",
    [status, commitSha, errorCode, id],
  );
}

router.get("/status", async (req, res, next) => {
  try {
    const ownerId = String(req.user.id);
    const credentials = await listUserProviderCredentialStatuses(ownerId);
    const credential = credentials.find((item) => item.provider_key === "github");
    const [usageRows] = await getDatabasePool().execute(
      "SELECT COUNT(*) AS used FROM github_push_attempts WHERE owner_id = ? AND status IN ('pending', 'successful') AND created_at >= DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 7 DAY)",
      [ownerId],
    );
    const used = Number(usageRows[0]?.used || 0);
    res.json({ connected: Boolean(credential), pushesUsed: used, pushLimit: PUSH_LIMIT, pushesRemaining: Math.max(0, PUSH_LIMIT - used), window: "rolling_7_days" });
  } catch (error) { next(error); }
});
router.put("/connection", async (req, res, next) => {
  try {
    const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";
    if (!validToken(token)) return res.status(400).json({ error: "Enter a valid GitHub fine-grained personal access token.", code: "INVALID_GITHUB_TOKEN" });
    const identity = await github(token, "/user");
    if (!identity?.login) throw fail(401, "GitHub could not verify this token.", "INVALID_GITHUB_TOKEN");
    await saveUserProviderCredential(String(req.user.id), "github", token);
    res.json({ connected: true, account: identity.login });
  } catch (error) { next(error); }
});
router.delete("/connection", async (req, res, next) => {
  try {
    const removed = await deleteUserProviderCredential(String(req.user.id), "github");
    res.json({ connected: false, removed });
  } catch (error) { next(error); }
});
router.post("/push", async (req, res, next) => {
  const ownerId = String(req.user.id);
  const projectId = typeof req.body?.projectId === "string" ? req.body.projectId : "";
  const repository = req.body?.repository;
  const branch = req.body?.branch || "main";
  let reservation;
  try {
    if (!projectId || projectId.length > 128 || !validRepo(repository) || !validBranch(branch)) {
      return res.status(400).json({ error: "Provide a valid projectId, owner/repository, and branch name.", code: "INVALID_GITHUB_PUSH" });
    }
    const token = await tokenFor(ownerId);
    const files = await projectFiles(getDatabasePool(), projectId, ownerId);
    reservation = await reservePush(ownerId, projectId, repository, branch);
    const [repoOwner, repoName] = repository.split("/");
    const ref = await github(token, `/repos/${repoOwner}/${repoName}/git/ref/heads/${branch}`);
    const parentSha = ref.object.sha;
    const parent = await github(token, `/repos/${repoOwner}/${repoName}/git/commits/${parentSha}`);
    const blobs = [];
    for (const file of files) {
      const blob = await github(token, `/repos/${repoOwner}/${repoName}/git/blobs`, {
        method: "POST", body: JSON.stringify({ content: file.content, encoding: "utf-8" }),
      });
      blobs.push({ path: file.path, mode: "100644", type: "blob", sha: blob.sha });
    }
    const tree = await github(token, `/repos/${repoOwner}/${repoName}/git/trees`, {
      method: "POST", body: JSON.stringify({ base_tree: parent.tree.sha, tree: blobs }),
    });
    const commit = await github(token, `/repos/${repoOwner}/${repoName}/git/commits`, {
      method: "POST", body: JSON.stringify({ message: "Update project from Wajeeh AI Builder", tree: tree.sha, parents: [parentSha] }),
    });
    await github(token, `/repos/${repoOwner}/${repoName}/git/refs/heads/${branch}`, {
      method: "PATCH", body: JSON.stringify({ sha: commit.sha, force: false }),
    });
    await finishPush(reservation.id, "successful", commit.sha);
    res.json({ success: true, repository, branch, commitSha: commit.sha, filesPushed: files.length, pushesUsed: reservation.used, pushLimit: PUSH_LIMIT });
  } catch (error) {
    if (reservation) await finishPush(reservation.id, "failed", null, error.code || "GITHUB_PUSH_FAILED").catch(() => {});
    next(error);
  }
});

export { PUSH_LIMIT, WINDOW_DAYS, reservePush, validBranch, validRepo };
export default router;
