import { Router } from "express";
import { createHash, randomUUID } from "node:crypto";
import { approveGenerationPlan, claimGenerationFileBatch, consumeMessageCredit, finalizeMessageUsage, recordMessageUsage, calculateMessageUsageCost, setGenerationAllowance } from "../billing/credits.js";
import { z, ZodError } from "zod";
import { selectProviders } from "../../src/lib/ai/routing.server.js";
import { estimateWithPricing } from "../../src/lib/ai/generation-estimate.server.js";
import { runCompletion } from "../../src/lib/ai/engine.server.js";
import { getDatabasePool } from "../db.js";
import { getUserProviderCredentials } from "../ai/provider-secrets.js";
import { cancelGenerationJob, startGenerationJob } from "../ai/generation-jobs.js";
import {
  FILES_SCHEMA,
  MODIFY_SCHEMA,
  PLAN_SCHEMA,
  PLANNER_SYSTEM,
  QUESTIONS_SCHEMA,
  QUESTIONS_SYSTEM,
  buildFilesPrompt,
  buildModifyPrompt,
  buildPlanPrompt,
  buildQuestionsPrompt,
} from "../../src/lib/ai/prompts.js";

const router = Router();

// A user task opens one usage session. Every model call records its actual token
// usage into that session; internal file batches remain authorized until finalization.
router.use(async (request, response, next) => {
  if (request.method !== "POST" || request.path === "/test-provider" || request.path === "/finalize" || request.path === "/approve" || request.path === "/cancel") return next();
  // The server issues fresh keys for user actions. Only /files may reuse
  // the short-lived key returned by /plan, and its retry allowance is bounded.
  const isFileBatch = request.path === "/files";
  const usageKey = isFileBatch ? String(request.body?.usageKey || "") : randomUUID();
  try {
    if (isFileBatch) {
      await claimGenerationFileBatch(request.user.id, usageKey, request.body?.batch?.map((file) => file?.path));
    } else {
      await consumeMessageCredit(request.user.id, usageKey, {
        operation: request.path,
        userAgent: String(request.get("user-agent") || "").slice(0, 160),
      });
    }
    request.aiUsageKey = usageKey;
    response.setHeader("X-Usage-Key", usageKey);
    next();
  } catch (error) {
    next(error);
  }
});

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

export const planSchema = z.object({
  idea: z.string().min(20).max(16000),
  name: z.string().max(120).optional(),
  stack: z.string().min(2).max(2500),
  generationMode: z.enum(["auto", "plan"]).default("plan"),
  answers: z.array(z.object({
    question: z.string().min(1).max(500),
    answer: z.string().max(2000),
  })).max(5).optional(),
  ...providerFields,
}).superRefine((data, context) => {
  if (data.generationMode === "plan" && (!data.answers || data.answers.length < 2)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["answers"],
      message: "Plan mode requires answers to at least two clarification questions.",
    });
  }
});

const questionsRequestSchema = z.object({
  idea: z.string().min(20).max(16000),
  stack: z.string().min(2).max(2500),
  ...providerFields,
});

const filesSchema = z.object({
  projectName: z.string().max(120).optional(),
  stack: z.string().min(2).max(2500),
  architecture: z.string().max(8000).optional(),
  allPaths: z.array(z.string().max(240)),
  batch: z.array(plannedFile).min(1).max(3),\n  referenceFiles: z.array(z.object({\n    path: z.string().min(1).max(240),\n    content: z.string().max(5000),\n  })).max(4).default([]),
  jobId: z.string().uuid().optional(),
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
  })),
  request: z.string().min(2).max(4000),
  projectId: z.string().min(1).max(128).optional(),
  attachmentIds: z.array(z.string().uuid()).default([]),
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
    const path = String(file?.path ?? "")
      .split("\\").join("/")
      .replace(/\/+/g, "/")
      .replace(/^\.?\//, "")
      .replace(/^\/+/, "")
      .trim();
    const segments = path.split("/");
    if (
      !path ||
      seen.has(path) ||
      /^[a-z]:/i.test(path) ||
      path.includes(String.fromCharCode(0)) ||
      segments.some((segment) => !segment || segment === "." || segment === ".." || segment === ".git" || segment === "node_modules")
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

export function normaliseQuestions(rawQuestions) {
  const seen = new Set();
  return (Array.isArray(rawQuestions) ? rawQuestions : [])
    .slice(0, 5)
    .map((question, index) => {
      const id = String(question?.id || `question-${index + 1}`).slice(0, 64);
      const text = String(question?.question || "").trim().slice(0, 500);
      if (!text || seen.has(id)) return null;
      seen.add(id);
      return {
        id,
        question: text,
        context: String(question?.context || "").trim().slice(0, 300),
        suggested_answers: (Array.isArray(question?.suggested_answers) ? question.suggested_answers : [])
          .map((answer) => String(answer).trim().slice(0, 100))
          .filter(Boolean)
          .slice(0, 4),
      };
    })
    .filter(Boolean);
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

export async function completion(data, options, request, signal) {
  const userProviderCredentials = request?.user?.id
    ? await getUserProviderCredentials(String(request.user.id))
    : {};
  let providerAllowlist;
  if (request?.aiUsageKey) {
    const candidates = selectProviders(
      data.providerKey,
      data.model,
      process.env,
      Object.keys(userProviderCredentials),
    );
    providerAllowlist = [];
    let unavailablePricingError;
    for (const provider of candidates) {
      try {
        calculateMessageUsageCost({
          providerKey: provider.key,
          model: data.model || provider.defaultModel,
          inputTokens: 0,
          outputTokens: 0,
        });
        providerAllowlist.push(provider.key);
      } catch (error) {
        if (error?.code !== "AI_TOKEN_PRICING_UNAVAILABLE") throw error;
        unavailablePricingError ??= error;
      }
    }
    if (!providerAllowlist.length) {
      throw unavailablePricingError || Object.assign(new Error("No configured provider has billable token pricing."), {
        code: "AI_TOKEN_PRICING_UNAVAILABLE",
        status: 503,
      });
    }
  }
  return runCompletion({
    providerKey: data.providerKey,
    model: data.model,
    baseUrl: data.baseUrl,
    userProviderCredentials,
    providerAllowlist,
    signal,
    ...options,
    ...(request?.aiUsageKey ? {
      onUsage: (usage) => recordMessageUsage(
        request.user.id, request.aiUsageKey, usage, randomUUID(),
      ),
    } : {}),
  });
}

router.post("/questions", async (request, response, next) => {
  try {
    const data = parseBody(questionsRequestSchema, request);
    const raw = await completion(data, {
      system: QUESTIONS_SYSTEM,
      prompt: buildQuestionsPrompt(data),
      responseFormat: "json",
      schema: QUESTIONS_SCHEMA,
    }, request);
    const questions = normaliseQuestions(raw?.questions);
    if (questions.length < 2) {
      return response.status(502).json({ error: "The AI did not return enough useful clarification questions. Please try again.", code: "EMPTY_QUESTIONS" });
    }
    return response.json({ questions });
  } catch (error) {
    next(error);
  } finally {
    await finalizeMessageUsage(request.user.id, request.aiUsageKey).catch(() => {});
  }
});

router.post("/plan", async (request, response, next) => {
  try {
    const data = parseBody(planSchema, request);
    const raw = await completion(data, {
      system: PLANNER_SYSTEM,
      prompt: buildPlanPrompt(data),
      responseFormat: "json",
      schema: PLAN_SCHEMA,
    }, request);
    const files = normaliseFiles(raw?.files);
    const plan = {
      project_name: String(raw?.project_name ?? data.name ?? "").slice(0, 120),
      project_type: String(raw?.project_type ?? "Other").slice(0, 80),
      architecture: String(raw?.architecture ?? "").slice(0, 8000),
      assumptions: String(raw?.assumptions ?? "").slice(0, 4000),
      incompatibilities: String(raw?.incompatibilities ?? "").slice(0, 2000),
      previewable: Boolean(raw?.previewable),
      run_instructions: String(raw?.run_instructions ?? "").slice(0, 6000),
      tech_tags: (Array.isArray(raw?.tech_tags) ? raw.tech_tags : []).slice(0, 4).map((tag) => String(tag).slice(0, 24)),
      files,
    };
    const planFingerprint = createHash("sha256").update(JSON.stringify(plan)).digest("hex");
    if (files.length) {
      await setGenerationAllowance(request.user.id, request.aiUsageKey, files.map((file) => file.path), planFingerprint);
      if (data.generationMode === "auto") {
        await approveGenerationPlan(request.user.id, request.aiUsageKey, planFingerprint);
      }
    }
    if (!files.length) {
      await finalizeMessageUsage(request.user.id, request.aiUsageKey);
      return response.status(502).json({ error: "The AI provider did not return a file plan. Try again.", code: "EMPTY_FILE_PLAN" });
    }
    const provider = selectProviders(data.providerKey, data.model)[0];
    const estimate = estimateWithPricing({ files, architecture: String(raw?.architecture ?? "").slice(0, 8000) }, provider.key, data.model || provider.defaultModel);
    return response.json({
      estimate,
      plan,
    });
  } catch (error) {
    await finalizeMessageUsage(request.user.id, request.aiUsageKey).catch(() => {});
    next(error);
  }
});


router.post("/approve", async (request, response, next) => {
  try {
    const usageKey = String(request.body?.usageKey || "");
    const plan = request.body?.plan;
    if (!usageKey || usageKey.length > 128 || !plan || typeof plan !== "object" || Array.isArray(plan)) {
      return response.status(400).json({ error: "A valid generation plan and usage key are required.", code: "INVALID_GENERATION_APPROVAL" });
    }
    const fingerprint = createHash("sha256").update(JSON.stringify(plan)).digest("hex");
    const result = await approveGenerationPlan(request.user.id, usageKey, fingerprint);
    return response.json(result);
  } catch (error) {
    next(error);
  }
});

router.post("/cancel", async (request, response) => {
  const jobId = String(request.body?.jobId || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId)) {
    return response.status(400).json({ error: "A valid generation job ID is required.", code: "INVALID_GENERATION_JOB" });
  }
  return response.json(cancelGenerationJob(String(request.user.id), jobId));
});

router.post("/files", async (request, response, next) => {
  let generationJob;
  try {
    const data = parseBody(filesSchema, request);
    if (data.jobId) generationJob = startGenerationJob(String(request.user.id), data.jobId);
    const raw = await completion(data, {
      prompt: buildFilesPrompt(data),
      responseFormat: "json",
      schema: FILES_SCHEMA,
    }, request, generationJob?.signal);
    const files = (Array.isArray(raw?.files) ? raw.files : [])
      .map((file) => ({
        path: resolvePlannedPath(file?.path, data.batch),
        content: typeof file?.content === "string" ? file.content : "",
      }))
      .filter((file) => file.path && file.content.trim().length > 0);
    return response.json({ files });
  } catch (error) {
    next(error);
  } finally {
    generationJob?.release();
  }
});

router.post("/modify", async (request, response, next) => {
  try {
    const data = parseBody(modifySchema, request);
    let attachments = [];
    if (data.attachmentIds.length) {
      if (!data.projectId) {
        const error = new Error("A project is required when attaching files.");
        error.status = 400;
        throw error;
      }
      const ids = [...new Set(data.attachmentIds)];
      const placeholders = ids.map(() => "?").join(", ");
      const [rows] = await getDatabasePool().execute(
        "SELECT id, original_name, mime_type, byte_size, text_content, text_truncated FROM user_uploads WHERE owner_id = ? AND project_id = ? AND id IN (" + placeholders + ")",
        [request.user.id, data.projectId, ...ids],
      );
      if (rows.length !== ids.length) {
        const error = new Error("One or more attached files could not be found in this project.");
        error.status = 404;
        error.code = "ATTACHMENT_NOT_FOUND";
        throw error;
      }
      attachments = rows.map((row) => ({
        id: row.id,
        name: row.original_name,
        mimeType: row.mime_type,
        size: Number(row.byte_size),
        text: row.text_content,
        textTruncated: Boolean(row.text_truncated),
      }));
    }
    const raw = await completion(data, {
      prompt: buildModifyPrompt({ ...data, attachments }),
      responseFormat: "json",
      schema: MODIFY_SCHEMA,
    }, request);
    const changes = (Array.isArray(raw?.changes) ? raw.changes : [])
      .map((change) => ({
        path: String(change?.path ?? "").replace(/^\/+/, "").split("\\").join("/").trim(),
        action: ["create", "update", "delete"].includes(change?.action) ? change.action : "update",
        content: typeof change?.content === "string" ? change.content : "",
      }))
      .filter((change) => change.path && !change.path.split("/").includes(".."));
    return response.json({
      reply: String(raw?.reply ?? "No changes were proposed.").slice(0, 4000),
      changes,
    });
  } catch (error) {
    next(error);
  } finally {
    await finalizeMessageUsage(request.user.id, request.aiUsageKey).catch(() => {});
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
    const result = await completion(data, {
      system: data.system,
      prompt: data.prompt,
      responseFormat: "text",
    }, request);
    const limit = data.maxChars ?? 60000;
    return response.json({ text: result.slice(0, limit), truncated: result.length > limit });
  } catch (error) {
    next(error);
  } finally {
    await finalizeMessageUsage(request.user.id, request.aiUsageKey).catch(() => {});
  }
});

router.post("/finalize", async (request, response, next) => {
  try {
    const usageKey = String(request.body?.usageKey || "");
    if (!usageKey || usageKey.length > 128) {
      return response.status(400).json({ error: "A valid generation usage key is required.", code: "INVALID_USAGE_KEY" });
    }
    const finalized = await finalizeMessageUsage(request.user.id, usageKey);
    if (!finalized) return response.status(404).json({ error: "The generation usage session was not found.", code: "AI_USAGE_SESSION_MISSING" });
    return response.json({ finalized: true });
  } catch (error) {
    next(error);
  }
});

export default router;
