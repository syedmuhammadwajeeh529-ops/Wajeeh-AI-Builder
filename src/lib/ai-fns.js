import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import { runCompletion } from "@/lib/ai/engine.server";
import {
  FILES_SCHEMA,
  MODIFY_SCHEMA,
  PLAN_SCHEMA,
  PLANNER_SYSTEM,
  buildFilesPrompt,
  buildModifyPrompt,
  buildPlanPrompt,
} from "@/lib/ai/prompts";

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

function normaliseFiles(rawFiles) {
  const seen = new Set();
  const files = [];
  for (const file of Array.isArray(rawFiles) ? rawFiles : []) {
    const path = String(file?.path ?? "")
      .replace(/\\/g, "/")
      .replace(/^\.?\//, "")
      .replace(/^\/+/, "")
      .trim();
    if (!path || seen.has(path) || path.includes("..")) continue;
    seen.add(path);
    files.push({
      path,
      language: String(file?.language ?? "").slice(0, 40),
      purpose: String(file?.purpose ?? "").slice(0, 400),
    });
    if (files.length >= 22) break;
  }
  return files;
}

export const planProject = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      idea: z.string().min(20).max(16000),
      name: z.string().max(120).optional(),
      stack: z.string().min(2).max(2500),
      ...providerFields,
    }),
  )
  .handler(async ({ data, context }) => {
    const raw = await runCompletion({
      sdk: context.getBase44(),
      providerKey: data.providerKey,
      model: data.model,
      baseUrl: data.baseUrl,
      system: PLANNER_SYSTEM,
      prompt: buildPlanPrompt(data),
      responseFormat: "json",
      schema: PLAN_SCHEMA,
    });

    const files = normaliseFiles(raw?.files);
    if (!files.length) throw new Error("The AI provider did not return a file plan. Try again.");

    return {
      plan: {
        project_name: String(raw?.project_name ?? data.name ?? "").slice(0, 120),
        architecture: String(raw?.architecture ?? "").slice(0, 8000),
        assumptions: String(raw?.assumptions ?? "").slice(0, 4000),
        incompatibilities: String(raw?.incompatibilities ?? "").slice(0, 2000),
        previewable: Boolean(raw?.previewable),
        run_instructions: String(raw?.run_instructions ?? "").slice(0, 6000),
        tech_tags: (Array.isArray(raw?.tech_tags) ? raw.tech_tags : [])
          .slice(0, 4)
          .map((tag) => String(tag).slice(0, 24)),
        files,
      },
    };
  });

export const generateFileBatch = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      projectName: z.string().max(120).optional(),
      stack: z.string().min(2).max(2500),
      architecture: z.string().max(8000).optional(),
      allPaths: z.array(z.string().max(240)).max(40),
      batch: z.array(plannedFile).min(1).max(6),
      ...providerFields,
    }),
  )
  .handler(async ({ data, context }) => {
    const raw = await runCompletion({
      sdk: context.getBase44(),
      providerKey: data.providerKey,
      model: data.model,
      baseUrl: data.baseUrl,
      prompt: buildFilesPrompt(data),
      responseFormat: "json",
      schema: FILES_SCHEMA,
    });

    // Models sometimes echo a path with a leading ./ or a project folder prefix.
    // Map every returned path back onto the planned file it belongs to.
    const resolvePlannedPath = (returned) => {
      const clean = String(returned ?? "")
        .replace(/\\/g, "/")
        .replace(/^\.?\//, "")
        .replace(/^\/+/, "")
        .trim();
      if (!clean) return null;
      const exact = data.batch.find((file) => file.path === clean);
      if (exact) return exact.path;
      const suffix = data.batch.find((file) => clean.endsWith(`/${file.path}`));
      if (suffix) return suffix.path;
      const name = clean.split("/").pop();
      const byName = data.batch.find((file) => file.path.split("/").pop() === name);
      return byName?.path ?? null;
    };

    const files = (Array.isArray(raw?.files) ? raw.files : [])
      .map((file) => ({
        path: resolvePlannedPath(file?.path),
        content: typeof file?.content === "string" ? file.content : "",
      }))
      .filter((file) => file.path && file.content.trim().length > 0);

    return { files };
  });

export const modifyProjectFiles = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      projectName: z.string().max(120).optional(),
      stack: z.string().min(2).max(2500),
      architecture: z.string().max(8000).optional(),
      fileTree: z
        .array(
          z.object({
            path: z.string().max(240),
            language: z.string().max(40).optional(),
            content: z.string().max(24000).optional(),
          }),
        )
        .max(300),
      request: z.string().min(2).max(4000),
      ...providerFields,
    }),
  )
  .handler(async ({ data, context }) => {
    const raw = await runCompletion({
      sdk: context.getBase44(),
      providerKey: data.providerKey,
      model: data.model,
      baseUrl: data.baseUrl,
      prompt: buildModifyPrompt(data),
      responseFormat: "json",
      schema: MODIFY_SCHEMA,
    });

    const changes = (Array.isArray(raw?.changes) ? raw.changes : [])
      .map((change) => {
        const action = ["create", "update", "delete"].includes(change?.action) ? change.action : "update";
        return {
          path: String(change?.path ?? "").replace(/^\/+/, "").replace(/\\/g, "/").trim(),
          action,
          content: typeof change?.content === "string" ? change.content : "",
        };
      })
      .filter((change) => change.path && !change.path.includes(".."))
      .slice(0, 12);

    return { reply: String(raw?.reply ?? "No changes were proposed.").slice(0, 4000), changes };
  });

export const testProvider = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ providerKey: z.string().max(60), model: z.string().max(80).optional(), baseUrl: z.string().max(400).optional() }))
  .handler(async ({ data, context }) => {
    const startedAt = Date.now();
    try {
      const result = await runCompletion({
        sdk: context.getBase44(),
        providerKey: data.providerKey,
        model: data.model,
        baseUrl: data.baseUrl,
        prompt: 'Reply with exactly this JSON: {"ok": true}',
        responseFormat: "json",
        schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
      });
      return { ok: result?.ok !== false, latencyMs: Date.now() - startedAt };
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - startedAt, error: error?.message ?? "Connection failed" };
    }
  });

// Text mode entry point: source code, documentation and explanations for any
// language. The answer is returned as-is — never parsed as JSON, indentation and
// code fences intact. Used for one-shot code/text generation outside the
// structured project workflow.
export const completeText = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      prompt: z.string().min(2).max(16000),
      system: z.string().max(8000).optional(),
      maxChars: z.number().int().min(200).max(200000).optional(),
      ...providerFields,
    }),
  )
  .handler(async ({ data, context }) => {
    const text = await runCompletion({
      sdk: context.getBase44(),
      providerKey: data.providerKey,
      model: data.model,
      baseUrl: data.baseUrl,
      system: data.system,
      prompt: data.prompt,
      responseFormat: "text",
    });

    const limit = data.maxChars ?? 60000;
    return { text: text.slice(0, limit), truncated: text.length > limit };
  });