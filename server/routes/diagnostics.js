import { Router } from "express";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { getDatabasePool } from "../db.js";
import { consumeMessageCredit, finalizeMessageUsage } from "../billing/credits.js";
import { completion } from "./ai.js";
import { analyzeProject } from "../diagnostics/analyze-project.js";
import { runProjectBuildTests } from "../diagnostics/run-project.js";
import { startProjectRuntime, getProjectRuntimeLogs, stopProjectRuntime } from "../diagnostics/run-runtime.js";

const router = Router();
const MAX_REPAIR_FILES = 6;
const MAX_REPAIR_DIAGNOSTICS = 30;
const MAX_REPAIR_SOURCE_CHARS = 24_000;
const MAX_REPAIR_OUTPUT_CHARS = 30_000;

function parse(value) {
  if (value && typeof value === "object") return value;
  if (typeof value === "string") {
    try { return JSON.parse(value); } catch { return {}; }
  }
  return {};
}

function fail(status, message, code = "DIAGNOSTICS_REPAIR_FAILED") {
  return Object.assign(new Error(message), { status, code });
}

function hashContent(value) {
  return createHash("sha256").update(String(value ?? ""), "utf8").digest("hex");
}

function isSafeProjectPath(filePath) {
  const value = String(filePath || "");
  if (!value || value.length > 240 || value.startsWith("/") ||
      /^[A-Za-z]:/.test(value) || value.includes("\\") || value.includes("\0")) return false;
  return value.split("/").every((part) => part && part !== "." && part !== "..");
}

function isSensitiveFile(filePath, content) {
  const name = String(filePath).split("/").pop().toLowerCase();
  if (
    name === ".env" || name.startsWith(".env.") ||
    [".npmrc", ".pypirc", ".netrc", ".git-credentials", "id_rsa", "id_ed25519", "credentials", "credentials.json", "secrets.json", "service-account.json", "service-account-key.json"].includes(name) ||
    /\.(?:pem|key|p12|pfx)$/i.test(name)
  ) return true;
  const source = String(content ?? "");
  return /(?:sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/.test(source);
}

const repairResponseSchema = z.object({
  summary: z.string().min(1).max(1500),
  changes: z.array(z.object({
    path: z.string().min(1).max(240),
    content: z.string().max(MAX_REPAIR_OUTPUT_CHARS),
    reason: z.string().max(600).default(""),
  })).max(MAX_REPAIR_FILES),
});

const REPAIR_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    summary: { type: "string" },
    changes: {
      type: "array",
      maxItems: MAX_REPAIR_FILES,
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          path: { type: "string" },
          content: { type: "string" },
          reason: { type: "string" },
        },
        required: ["path", "content", "reason"],
      },
    },
  },
  required: ["summary", "changes"],
};

router.post("/:projectId/run", async (request, response, next) => {
  const projectId = String(request.params.projectId || "");
  const ownerId = String(request.user.id);
  if (!projectId || projectId.length > 128) {
    return response.status(400).json({ error: "Invalid project ID", code: "INVALID_PROJECT_ID" });
  }
  try {
    const pool = getDatabasePool();
    const [projects] = await pool.execute(
      "SELECT data FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ? LIMIT 1",
      [projectId, ownerId],
    );
    if (!projects.length) return response.status(404).json({ error: "Project not found", code: "PROJECT_NOT_FOUND" });
    const [fileRows] = await pool.execute(
      "SELECT data FROM app_records WHERE entity = 'ProjectFile' AND project_id = ? AND owner_id = ? ORDER BY id LIMIT 501",
      [projectId, ownerId],
    );
    const project = parse(projects[0].data);
    const files = fileRows.map((row) => parse(row.data));
    const result = analyzeProject(project, files);
    return response.json({
      project: { id: projectId, name: String(project.name || "Untitled project") },
      ...result,
    });
  } catch (error) {
    next(error);
  }
});


router.post("/:projectId/execute", async (request, response, next) => {
  const projectId = String(request.params.projectId || "");
  const ownerId = String(request.user.id);
  if (!projectId || projectId.length > 128) {
    return response.status(400).json({ error: "Invalid project ID", code: "INVALID_PROJECT_ID" });
  }
  try {
    const pool = getDatabasePool();
    const [projects] = await pool.execute(
      "SELECT id FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ? LIMIT 1",
      [projectId, ownerId],
    );
    if (!projects.length) {
      return response.status(404).json({ error: "Project not found", code: "PROJECT_NOT_FOUND" });
    }
    const [fileRows] = await pool.execute(
      "SELECT data FROM app_records WHERE entity = 'ProjectFile' AND project_id = ? AND owner_id = ? ORDER BY id LIMIT 501",
      [projectId, ownerId],
    );
    if (fileRows.length > 500) {
      return response.status(413).json({ error: "This project has too many files for a sandbox run.", code: "PROJECT_RUN_FILE_LIMIT" });
    }
    const files = fileRows.map((row) => parse(row.data));
    const result = await runProjectBuildTests(files);
    return response.json(result);
  } catch (error) {
    if (Number.isInteger(error.status)) {
      return response.status(error.status).json({
        error: error.message,
        code: error.code || "PROJECT_RUN_FAILED",
        ...(error.logs !== undefined ? { logs: error.logs } : {}),
        ...(error.stages !== undefined ? { stages: error.stages } : {}),
        ...(error.errorGroups !== undefined ? { errorGroups: error.errorGroups } : {}),
      });
    }
    return next(error);
  }
});

async function loadOwnedProjectFiles(projectId, ownerId) {
  const pool = getDatabasePool();
  const [projects] = await pool.execute(
    "SELECT id FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ? LIMIT 1",
    [projectId, ownerId],
  );
  if (!projects.length) throw fail(404, "Project not found", "PROJECT_NOT_FOUND");
  const [fileRows] = await pool.execute(
    "SELECT data FROM app_records WHERE entity = 'ProjectFile' AND project_id = ? AND owner_id = ? ORDER BY id LIMIT 501",
    [projectId, ownerId],
  );
  if (fileRows.length > 500) throw fail(413, "This project has too many files for a runtime.", "PROJECT_RUNTIME_FILE_LIMIT");
  return fileRows.map((row) => parse(row.data));
}

function runtimeErrorResponse(error, response, next) {
  if (Number.isInteger(error.status)) {
    return response.status(error.status).json({
      error: error.message,
      code: error.code || "PROJECT_RUNTIME_FAILED",
      ...(error.logs !== undefined ? { logs: error.logs } : {}),
    });
  }
  return next(error);
}

router.post("/:projectId/runtime/start", async (request, response, next) => {
  const projectId = String(request.params.projectId || "");
  const ownerId = String(request.user.id);
  if (!projectId || projectId.length > 128) return response.status(400).json({ error: "Invalid project ID", code: "INVALID_PROJECT_ID" });
  try {
    const files = await loadOwnedProjectFiles(projectId, ownerId);
    return response.json(await startProjectRuntime(projectId, ownerId, files));
  } catch (error) {
    return runtimeErrorResponse(error, response, next);
  }
});

router.get("/:projectId/runtime/logs", async (request, response, next) => {
  const projectId = String(request.params.projectId || "");
  const ownerId = String(request.user.id);
  if (!projectId || projectId.length > 128) return response.status(400).json({ error: "Invalid project ID", code: "INVALID_PROJECT_ID" });
  try {
    const [projects] = await getDatabasePool().execute(
      "SELECT id FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ? LIMIT 1",
      [projectId, ownerId],
    );
    if (!projects.length) return response.status(404).json({ error: "Project not found", code: "PROJECT_NOT_FOUND" });
    return response.json(await getProjectRuntimeLogs(projectId, ownerId));
  } catch (error) {
    return runtimeErrorResponse(error, response, next);
  }
});

router.post("/:projectId/runtime/stop", async (request, response, next) => {
  const projectId = String(request.params.projectId || "");
  const ownerId = String(request.user.id);
  if (!projectId || projectId.length > 128) return response.status(400).json({ error: "Invalid project ID", code: "INVALID_PROJECT_ID" });
  try {
    const [projects] = await getDatabasePool().execute(
      "SELECT id FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ? LIMIT 1",
      [projectId, ownerId],
    );
    if (!projects.length) return response.status(404).json({ error: "Project not found", code: "PROJECT_NOT_FOUND" });
    return response.json(await stopProjectRuntime(projectId, ownerId));
  } catch (error) {
    return runtimeErrorResponse(error, response, next);
  }
});

router.post("/:projectId/repair", async (request, response, next) => {
  const projectId = String(request.params.projectId || "");
  const ownerId = String(request.user.id);
  if (!projectId || projectId.length > 128) {
    return response.status(400).json({ error: "Invalid project ID", code: "INVALID_PROJECT_ID" });
  }

  let usageKey = null;
  try {
    const pool = getDatabasePool();
    const [projects] = await pool.execute(
      "SELECT data FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ? LIMIT 1",
      [projectId, ownerId],
    );
    if (!projects.length) return response.status(404).json({ error: "Project not found", code: "PROJECT_NOT_FOUND" });
    const [fileRows] = await pool.execute(
      "SELECT id, data FROM app_records WHERE entity = 'ProjectFile' AND project_id = ? AND owner_id = ? ORDER BY id LIMIT 501",
      [projectId, ownerId],
    );
    const project = parse(projects[0].data);
    const files = fileRows.map((row) => ({ ...parse(row.data), id: String(row.id) }));
    const diagnostics = analyzeProject(project, files).diagnostics
      .filter((item) => item.severity === "error" || item.severity === "warning");
    const affectedPaths = [...new Set(diagnostics.map((item) => item.filePath).filter(Boolean))];
    const fileByPath = new Map(files.filter((file) => file.kind !== "folder").map((file) => [file.path, file]));
    const targetFiles = affectedPaths
      .map((filePath) => fileByPath.get(filePath))
      .filter((file) => file && typeof file.content === "string" &&
        file.content.length <= MAX_REPAIR_SOURCE_CHARS &&
        isSafeProjectPath(file.path) &&
        !file.content.includes("\0") &&
        !isSensitiveFile(file.path, file.content))
      .slice(0, MAX_REPAIR_FILES);
    if (!targetFiles.length) {
      return response.status(400).json({
        error: "No affected text files can be sent safely for AI repair. Check the issue list and remove any credentials from project files first.",
        code: "NO_SAFE_REPAIR_FILES",
      });
    }

    usageKey = randomUUID();
    await consumeMessageCredit(ownerId, usageKey, {
      operation: "diagnostics-repair",
      userAgent: String(request.get("user-agent") || "").slice(0, 160),
    });
    request.aiUsageKey = usageKey;
    response.setHeader("X-Usage-Key", usageKey);

    const repairPrompt = [
      "Review these static diagnostics and propose the smallest safe code changes that fix them.",
      "Only edit the listed existing files. Do not create files, change dependencies, change the framework, add credentials, or rewrite unrelated code.",
      "Return the complete replacement content for each changed file. Preserve existing behavior and formatting where possible.",
      "If a diagnostic is a false positive or cannot be safely fixed from the supplied files, leave that file unchanged.",
      "",
      "Project:",
      JSON.stringify({
        name: project.name || "Untitled project",
        stack: project.stack || project.framework || "unspecified",
        architecture: String(project.architecture || "").slice(0, 3000),
      }),
      "",
      "Diagnostics:",
      JSON.stringify(diagnostics.filter((item) => !item.filePath || targetFiles.some((file) => file.path === item.filePath)).slice(0, MAX_REPAIR_DIAGNOSTICS)),
      "",
      "Affected files:",
      JSON.stringify(targetFiles.map((file) => ({ path: file.path, content: file.content }))),
    ].join("\n");

    const raw = await completion(
      { providerKey: "auto" },
      {
        system: "You are a careful senior software engineer preparing a reviewable repair proposal for an existing project. Never invent credentials. Never change unrelated files. Your output is a proposal only; a human will review and approve it.",
        prompt: repairPrompt,
        responseFormat: "json",
        schema: REPAIR_SCHEMA,
      },
      request,
    );
    const parsed = repairResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw fail(502, "The AI provider did not return a valid repair proposal. Try again.", "INVALID_REPAIR_PROPOSAL");
    }

    const targetByPath = new Map(targetFiles.map((file) => [file.path, file]));
    const seenPaths = new Set();
    const changes = [];
    for (const change of parsed.data.changes) {
      const source = targetByPath.get(change.path);
      if (!source || seenPaths.has(change.path) || change.content.includes("\0")) continue;
      seenPaths.add(change.path);
      if (change.content === source.content) continue;
      changes.push({
        file_id: source.id,
        path: source.path,
        reason: change.reason,
        base_hash: hashContent(source.content),
        proposed_content: change.content,
        original_content: source.content,
      });
    }
    if (!changes.length) {
      throw fail(502, "The AI could not identify a safe change for the reported issues.", "NO_REPAIR_CHANGES");
    }

    const [stillOwnedProjects] = await pool.execute(
      "SELECT id FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ? LIMIT 1",
      [projectId, ownerId],
    );
    if (!stillOwnedProjects.length) throw fail(404, "Project not found", "PROJECT_NOT_FOUND");

    const proposalId = randomUUID();
    const createdAt = new Date().toISOString();
    const proposalData = {
      project_id: projectId,
      status: "pending",
      summary: parsed.data.summary,
      created_at: createdAt,
      changes: changes.map(({ original_content, ...change }) => change),
    };
    await pool.execute(
      "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'ProjectRepairProposal', ?, ?, CAST(? AS JSON))",
      [proposalId, ownerId, projectId, JSON.stringify(proposalData)],
    );
    return response.json({
      proposalId,
      summary: parsed.data.summary,
      changes: changes.map((change) => ({
        path: change.path,
        reason: change.reason,
        originalContent: change.original_content,
        proposedContent: change.proposed_content,
      })),
    });
  } catch (error) {
    next(error);
  } finally {
    if (usageKey) await finalizeMessageUsage(ownerId, usageKey).catch(() => {});
  }
});

router.post("/:projectId/repair/apply", async (request, response, next) => {
  const projectId = String(request.params.projectId || "");
  const ownerId = String(request.user.id);
  const bodySchema = z.object({
    proposalId: z.string().uuid(),
    backupVersionId: z.string().uuid(),
  });
  const parsedBody = bodySchema.safeParse(request.body ?? {});
  if (!parsedBody.success) {
    return response.status(400).json({ error: "A valid repair proposal and backup snapshot are required.", code: "INVALID_REPAIR_APPLY" });
  }
  if (!projectId || projectId.length > 128) {
    return response.status(400).json({ error: "Invalid project ID", code: "INVALID_PROJECT_ID" });
  }

  const db = await getDatabasePool().getConnection();
  try {
    await db.beginTransaction();
    const [projectRows] = await db.execute(
      "SELECT data FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ? FOR UPDATE",
      [projectId, ownerId],
    );
    if (!projectRows.length) throw fail(404, "Project not found", "PROJECT_NOT_FOUND");
    const projectData = parse(projectRows[0].data);

    const [proposalRows] = await db.execute(
      "SELECT data FROM app_records WHERE entity = 'ProjectRepairProposal' AND id = ? AND project_id = ? AND owner_id = ? FOR UPDATE",
      [parsedBody.data.proposalId, projectId, ownerId],
    );
    if (!proposalRows.length) throw fail(404, "Repair proposal not found", "REPAIR_PROPOSAL_NOT_FOUND");
    const proposal = parse(proposalRows[0].data);
    if (proposal.status !== "pending" || !Array.isArray(proposal.changes) || !proposal.changes.length || proposal.changes.length > MAX_REPAIR_FILES) {
      throw fail(409, "This repair proposal is no longer pending.", "REPAIR_PROPOSAL_NOT_PENDING");
    }

    const [backupRows] = await db.execute(
      "SELECT files FROM project_version_snapshots WHERE version_id = ? AND project_id = ? AND owner_id = ? FOR UPDATE",
      [parsedBody.data.backupVersionId, projectId, ownerId],
    );
    if (!backupRows.length) throw fail(409, "Create a version snapshot before applying the repair.", "REPAIR_BACKUP_REQUIRED");
    const backupFiles = parse(backupRows[0].files);
    if (!Array.isArray(backupFiles)) throw fail(500, "The backup snapshot is invalid.");
    const backupByPath = new Map(backupFiles.map((file) => [file.path, file]));

    const [currentRows] = await db.execute(
      "SELECT id, data FROM app_records WHERE entity = 'ProjectFile' AND project_id = ? AND owner_id = ? ORDER BY id FOR UPDATE",
      [projectId, ownerId],
    );
    const currentById = new Map(currentRows.map((row) => [String(row.id), { recordId: String(row.id), data: parse(row.data) }]));
    const appliedPaths = [];

    for (const change of proposal.changes) {
      const currentEntry = currentById.get(String(change.file_id));
      const current = currentEntry?.data;
      const backup = backupByPath.get(change.path);
      if (!current || !isSafeProjectPath(change.path) || current.path !== change.path ||
          hashContent(current.content) !== change.base_hash ||
          !backup || hashContent(backup.content) !== change.base_hash) {
        throw fail(409, `The file ${change.path} changed after this proposal was created. Run diagnostics and request a new repair.`, "REPAIR_FILE_CONFLICT");
      }
      if (typeof change.proposed_content !== "string" ||
          change.proposed_content.length > MAX_REPAIR_OUTPUT_CHARS ||
          change.proposed_content.includes("\0")) {
        throw fail(400, `The proposed content for ${change.path} is invalid.`, "INVALID_REPAIR_CONTENT");
      }
      const updatedData = { ...current, content: change.proposed_content };
      currentEntry.data = updatedData;
      await db.execute(
        "UPDATE app_records SET data = CAST(? AS JSON) WHERE id = ? AND entity = 'ProjectFile' AND owner_id = ? AND project_id = ?",
        [JSON.stringify(updatedData), currentEntry.recordId, ownerId, projectId],
      );
      appliedPaths.push(change.path);
    }

    const snapshotFiles = [...currentById.values()].map((entry) => entry.data);
    const nextVersion = (Number(projectData.version) || 0) + 1;
    const afterVersionId = randomUUID();
    const afterVersionData = {
      project_id: projectId,
      version_number: nextVersion,
      label: "After AI repair",
      summary: String(proposal.summary || "Applied AI repair proposal").slice(0, 2000),
      changed_files: appliedPaths.slice(0, 40),
      files_count: snapshotFiles.length,
      source: "ai-repair",
    };
    await db.execute(
      "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'ProjectVersion', ?, ?, CAST(? AS JSON))",
      [afterVersionId, ownerId, projectId, JSON.stringify(afterVersionData)],
    );
    await db.execute(
      "INSERT INTO project_version_snapshots (version_id, project_id, owner_id, files) VALUES (?, ?, ?, CAST(? AS JSON))",
      [afterVersionId, projectId, ownerId, JSON.stringify(snapshotFiles)],
    );
    await db.execute(
      "UPDATE app_records SET data = JSON_SET(data, '$.version', ?) WHERE entity = 'Project' AND id = ? AND owner_id = ?",
      [nextVersion, projectId, ownerId],
    );

    const updatedProposal = {
      ...proposal,
      status: "applied",
      applied_at: new Date().toISOString(),
      result_version_id: afterVersionId,
    };
    await db.execute(
      "UPDATE app_records SET data = CAST(? AS JSON) WHERE id = ? AND entity = 'ProjectRepairProposal' AND owner_id = ? AND project_id = ?",
      [JSON.stringify(updatedProposal), parsedBody.data.proposalId, ownerId, projectId],
    );
    await db.commit();
    return response.json({
      applied: true,
      paths: appliedPaths,
      version: { id: afterVersionId, version_number: nextVersion },
    });
  } catch (error) {
    await db.rollback();
    next(error);
  } finally {
    db.release();
  }
});

export default router;
