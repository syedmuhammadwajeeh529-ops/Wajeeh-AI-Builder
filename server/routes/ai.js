import { randomUUID } from "node:crypto";
import { Router } from "express";
import { consumeMessageCredit, refundMessageCredit } from "../credits.js";
import { z, ZodError } from "zod";
import { runCompletion } from "../../src/lib/ai/engine.server.js";
import {
  FILES_SCHEMA,
  MODIFY_SCHEMA,
  PLAN_SCHEMA,
  PLANNER_SYSTEM,
  buildFilesPrompt,
  buildModifyPrompt,
  buildPlanPrompt,
} from "../../src/lib/ai/prompts.js";

const router = Router();

const providerFields = {
  providerKey: z.string().max(60).optional(),
  model: z.string().max(80).optional(),
  baseUrl: z.string().max(400).optional(),
};

const plannedFile = z.object({
  path: z.string().min(1).max(240),
  language: z.string().max(40).optional(),
  purpose: z.string().max(400).optional(),
});

const planSchema = z.object({
  idea: z.string().min(20).max(16000),
  name: z.string().max(120).optional(),
  stack: z.string().min(2).max(2500),
  ...providerFields,
});

const filesSchema = z.object({
  projectName: z.string().max(120).optional(),
  stack: z.string().min(2).max(2500),
  architecture: z.string().max(8000).optional(),
  allPaths: z.array(z.string().max(240)).max(250),
  batch: z.array(plannedFile).min(1).max(6),
  ...providerFields,
});

const modifySchema = z.object({
  projectName: z.string().max(120).optional(),
  stack: z.string().min(2).max(2500),
  architecture: z.string().max(8000).optional(),
  fileTree: z.array(z.object({
    path: z.string().max(240),
    language: z.string().max(40).optional(),
    content: z.string().max(24000).optional(),
  })).max(250),
  request: z.string().min(2).max(4000),
  ...providerFields,
});

const providerTestSchema = z.object({
  providerKey: z.string().max(60),
  model: z.string().max(80).optional(),
  baseUrl: z.string().max(400).optional(),
});

const textSchema = z.object({
  prompt: z.string().min(2).max(16000),
  system: z.string().max(8000).optional(),
  maxChars: z.number().int().min(200).max(200000).optional(),
  ...providerFields,
});

export function normaliseFiles(rawFiles) {
  const seen = new Set();
  const files = [];
  for (const file of Array.isArray(rawFiles) ? rawFiles : []) {
    if (files.length >= 250) break;
    const path = String(file?.path ?? "")
      .split("\\").join("/")
      .replace(/\/+/g, "/")
      .replace(/^\.?\//, "")
      .replace(/^\/+/, "")
      .trim();
    const segments = path.split("/");
    if (
      !path ||
      path.length > 240 ||
      seen.has(path) ||
      /^[a-z]:/i.test(path) ||
      path.includes(String.fromCharCode(0)) ||
      segments.some((segment) => !segment || segment === "." || segment === ".." || segment === ".git" || segment === "node_modules") ||
      (/^\.env(?:\..+)?$/i.test(segments.at(-1)) && !/^\.env\.(example|sample|template)$/i.test(segments.at(-1)))
    ) continue;
    seen.add(path);
    files.push({
      path,
      language: String(file?.language ?? "").slice(0, 40),
      purpose: String(file?.purpose ?? "").slice(0, 400),
    });
  }
  return files;
}

export function resolvePlannedPath(returned, batch) {
  const clean = String(returned ?? "")
    .split("\\").join("/")
      .replace(/^\.?\//, "")
      .replace(/^\/+/, "")
    .trim();
  if (!clean) return null;
  const exact = batch.find((file) => file.path === clean);
  if (exact) return exact.path;
  const suffixMatches = batch
    .filter((file) => clean.endsWith(`/${file.path}`))
    .sort((left, right) => right.path.length - left.path.length);
  if (suffixMatches.length) return suffixMatches[0].path;
  const name = clean.split("/").pop();
  const basenameMatches = batch.filter((file) => file.path.split("/").pop() === name);
  return basenameMatches.length === 1 ? basenameMatches[0].path : null;
}

export function normaliseResolvedStack(raw) {
  const fields = ["stack_label", "app_type", "language", "framework", "frontend", "backend", "database", "auth_system", "styling", "deployment"];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const resolved = Object.fromEntries(fields.map((key) => [key, String(raw[key] ?? "").trim().slice(0, 500)]));
  return fields.every((key) => resolved[key].length > 0) ? resolved : null;
}

export function normaliseChanges(rawChanges) {
  const seen = new Set();
  const changes = [];
  for (const change of Array.isArray(rawChanges) ? rawChanges : []) {
    if (changes.length >= 100) break;
    const path = normaliseFiles([{ path: change?.path }])[0]?.path;
    if (!path || seen.has(path)) continue;
    const action = ["create", "update", "delete"].includes(change?.action) ? change.action : "update";
    const content = typeof change?.content === "string" ? change.content : "";
    if (action !== "delete" && !content.trim()) continue;
    seen.add(path);
    changes.push({ path, action, content });
  }
  return changes;
}

function parseBody(schema, request) {
  try {
    return schema.parse(request.body ?? {});
  } catch (error) {
    if (error instanceof ZodError) {
      const details = error.issues.map((issue) => issue.message).slice(0, 5).join("; ");
      const validationError = new Error(details || "Invalid request body");
      validationError.status = 400;
      validationError.code = "INVALID_REQUEST";
      throw validationError;
    }
    throw error;
  }
}

async function meteredCompletion(request, data, options) {
  const suppliedKey = String(request.get("Idempotency-Key") || "").trim();
  const idempotencyKey = suppliedKey && suppliedKey.length <= 128 ? suppliedKey : randomUUID();
  await consumeMessageCredit(request.user.id, idempotencyKey);
  try {
    return await completion(data, options);
  } catch (error) {
    await refundMessageCredit(request.user.id, idempotencyKey).catch((refundError) => {
      process.stderr.write(`Credit refund failed for user ${request.user.id}: ${refundError.message}\n`);
    });
    throw error;
  }
}

async function completion(data, options) {
  return runCompletion({
    providerKey: data.providerKey,
    model: data.model,
    baseUrl: data.baseUrl,
    ...options,
  });
}

router.post("/plan", async (request, response, next) => {
  try {
    const data = parseBody(planSchema, request);
    const raw = await meteredCompletion(request, data, {
      system: PLANNER_SYSTEM,
      prompt: buildPlanPrompt(data),
      responseFormat: "json",
      schema: PLAN_SCHEMA,
    });
    const files = normaliseFiles(raw?.files);
    if (!files.length) {
      return response.status(502).json({ error: "The AI provider did not return a file plan. Try again.", code: "EMPTY_FILE_PLAN" });
    }
    const resolvedStack = normaliseResolvedStack(raw?.resolved_stack);
    if (!resolvedStack) {
      return response.status(502).json({ error: "The AI provider did not return a complete, structured technology stack. Review the brief and try planning again.", code: "INCOMPLETE_RESOLVED_STACK" });
    }
    return response.json({
      plan: {
        project_name: String(raw?.project_name ?? data.name ?? "").slice(0, 120),
        resolved_stack: resolvedStack,
        architecture: String(raw?.architecture ?? "").slice(0, 8000),
        assumptions: String(raw?.assumptions ?? "").slice(0, 4000),
        incompatibilities: String(raw?.incompatibilities ?? "").slice(0, 2000),
        previewable: Boolean(raw?.previewable),
        run_instructions: String(raw?.run_instructions ?? "").slice(0, 6000),
        tech_tags: (Array.isArray(raw?.tech_tags) ? raw.tech_tags : []).slice(0, 4).map((tag) => String(tag).slice(0, 24)),
        files,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post("/files", async (request, response, next) => {
  try {
    const data = parseBody(filesSchema, request);
    const raw = await meteredCompletion(request, data, {
      prompt: buildFilesPrompt(data),
      responseFormat: "json",
      schema: FILES_SCHEMA,
    });
    const files = (Array.isArray(raw?.files) ? raw.files : [])
      .map((file) => ({
        path: resolvePlannedPath(file?.path, data.batch),
        content: typeof file?.content === "string" ? file.content : "",
      }))
      .filter((file) => file.path && file.content.trim().length > 0);
    return response.json({ files });
  } catch (error) {
    next(error);
  }
});

router.post("/modify", async (request, response, next) => {
  try {
    const data = parseBody(modifySchema, request);
    const raw = await meteredCompletion(request, data, {
      prompt: buildModifyPrompt(data),
      responseFormat: "json",
      schema: MODIFY_SCHEMA,
    });
    const changes = normaliseChanges(raw?.changes);
    return response.json({
      reply: String(raw?.reply ?? "No changes were proposed.").slice(0, 4000),
      changes,
    });
  } catch (error) {
    next(error);
  }
});

router.post("/test-provider", async (request, response) => {
  const startedAt = Date.now();
  try {
    const data = parseBody(providerTestSchema, request);
    const result = await completion(data, {
      prompt: 'Reply with exactly this JSON: {"ok": true}',
      responseFormat: "json",
      schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
    });
    return response.json({ ok: result?.ok !== false, latencyMs: Date.now() - startedAt });
  } catch (error) {
    return response.json({
      ok: false,
      latencyMs: Date.now() - startedAt,
      error: error?.message ?? "Connection failed",
    });
  }
});

router.post("/complete-text", async (request, response, next) => {
  try {
    const data = parseBody(textSchema, request);
    const result = await meteredCompletion(request, data, {
      system: data.system,
      prompt: data.prompt,
      responseFormat: "text",
    });
    const limit = data.maxChars ?? 60000;
    return response.json({ text: result.slice(0, limit), truncated: result.length > limit });
  } catch (error) {
    next(error);
  }
});

export default router;
