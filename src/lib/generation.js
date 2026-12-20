import { appData } from "@/api/appData";
import { generateFileBatch } from "@/lib/ai-fns";
import { stackBrief } from "@/lib/stackPreset";
import { detectLanguage } from "@/lib/languages";
import { baseName } from "@/lib/tree";
import { loadProjectFiles } from "@/lib/projectData";

const BATCH_SIZE = 3;

export function chunk(items, size) {
  const batches = [];
  for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size));
  return batches;
}

/**
 * Runs the generation workflow: plan the architecture, then write the files in
 * batches so a large project never depends on one huge model response.
 */
export async function generateProjectContent({ project, plan, providerKey, model, baseUrl, creditKey, onProgress = () => {} }) {
  const stack = stackBrief(plan.resolved_stack ?? project);
  if (!plan?.files?.length) throw new Error("An approved file plan is required before generation.");

  onProgress({
    phase: "planned",
    message: `Architecture ready — ${plan.files.length} files planned`,
    percent: 18,
    plan,
  });

  const batches = chunk(plan.files, BATCH_SIZE);
  const allPaths = plan.files.map((file) => file.path);
  const generated = [];

  for (let index = 0; index < batches.length; index += 1) {
    const batch = batches[index];
    onProgress({
      phase: "files",
      message: `Writing ${batch.map((file) => file.path).join(", ")}`,
      percent: 18 + Math.round(((index + 0.4) / batches.length) * 68),
      plan,
    });
    const completed = new Map();
    let remaining = batch;

    for (let attempt = 1; attempt <= 3 && remaining.length; attempt += 1) {
      const result = await generateFileBatch({
        data: {
          projectName: plan.project_name || project.name,
          stack,
          architecture: plan.architecture,
          allPaths,
          batch: remaining,
          providerKey,
          model,
          baseUrl,
          idempotencyKey: creditKey,
        },
      });

      for (const file of result.files ?? []) {
        if (remaining.some((planned) => planned.path === file.path) && typeof file.content === "string" && file.content.trim()) {
          completed.set(file.path, file.content);
        }
      }

      remaining = remaining.filter((planned) => !completed.has(planned.path));
      if (remaining.length && attempt < 3) {
        onProgress({
          phase: "files",
          message: `Retrying ${remaining.length} incomplete file(s): ${remaining.map((file) => file.path).join(", ")}`,
          percent: 18 + Math.round(((index + 0.7) / batches.length) * 68),
          plan,
        });
      }
    }

    if (remaining.length) {
      throw new Error(`Generation was incomplete. The AI did not produce: ${remaining.map((file) => file.path).join(", ")}. Nothing will be marked complete. Please retry generation.`);
    }

    generated.push(...batch.map((file) => ({ path: file.path, content: completed.get(file.path) })));
    onProgress({
      phase: "files",
      message: `${generated.length} of ${plan.files.length} files written`,
      percent: 18 + Math.round(((index + 1) / batches.length) * 68),
      plan,
    });
  }

  const byPath = new Map(generated.map((file) => [file.path, file.content]));
  const missing = plan.files.filter((file) => !byPath.has(file.path) || !byPath.get(file.path)?.trim());
  if (missing.length) {
    throw new Error(`Generation stopped because ${missing.length} planned file(s) are missing: ${missing.map((file) => file.path).join(", ")}.`);
  }
  const files = plan.files.map((file) => ({
    path: file.path,
    content: byPath.get(file.path),
    language: detectLanguage(file.path),
  }));

  return { plan, files };
}

export async function persistGeneration({ project, plan, files, providerKey, model, durationMs, startedAt, validationReport }) {
  await appData.entities.ProjectFile.deleteMany({ project_id: project.id });
  await appData.entities.ProjectFile.bulkCreate(
    files.map((file) => ({
      project_id: project.id,
      path: file.path,
      name: baseName(file.path),
      kind: "file",
      language: file.language ?? detectLanguage(file.path),
      content: file.content,
      size: file.content.length,
    })),
  );

  const tags = (plan.tech_tags?.length ? plan.tech_tags : project.tech_tags) ?? [];
  const updated = await appData.entities.Project.update(project.id, {
    name: project.name,
    status: validationReport?.passed === false ? "needs_attention" : "generated",
    validation_report: validationReport ?? null,
    architecture: plan.architecture,
    stack_label: plan.resolved_stack?.stack_label || project.stack_label,
    app_type: plan.resolved_stack?.app_type || project.app_type,
    language: plan.resolved_stack?.language || project.language,
    framework: plan.resolved_stack?.framework || project.framework,
    frontend: plan.resolved_stack?.frontend || project.frontend,
    backend: plan.resolved_stack?.backend || project.backend,
    database: plan.resolved_stack?.database || project.database,
    auth_system: plan.resolved_stack?.auth_system || project.auth_system,
    styling: plan.resolved_stack?.styling || project.styling,
    deployment: plan.resolved_stack?.deployment || project.deployment,
    assumptions: plan.assumptions,
    incompatibilities: plan.incompatibilities,
    run_instructions: plan.run_instructions,
    previewable: plan.previewable,
    tech_tags: tags,
    file_count: files.length,
    version: 1,
    ai_provider: providerKey || "gemini",
    ai_model: model || "gemini-3.8-flash",
    last_generated_at: new Date().toISOString(),
  });

  await appData.entities.ProjectVersion.create({
    project_id: project.id,
    version_number: 1,
    label: "Initial generation",
    summary: plan.architecture?.slice(0, 500) ?? "",
    files_count: files.length,
    changed_files: files.slice(0, 40).map((file) => file.path),
    source: "generation",
  });

  await appData.entities.GenerationHistory.create({
    project_id: project.id,
    project_name: project.name,
    prompt: project.idea,
    stack_label: project.stack_label || project.language || "",
    provider: providerKey || "gemini",
    model: model || "gemini-3.8-flash",
    status: validationReport?.passed === false ? "needs_attention" : "success",
    validation_report: validationReport ?? null,
    duration_ms: durationMs,
    files_count: files.length,
  });

  return updated;
}

export async function recordGenerationFailure({ project, providerKey, model, durationMs, error }) {
  await appData.entities.Project.update(project.id, { status: "failed" });
  await appData.entities.GenerationHistory.create({
    project_id: project.id,
    project_name: project.name,
    prompt: project.idea,
    stack_label: project.stack_label || "",
    provider: providerKey || "gemini",
    model: model || "gemini-3.8-flash",
    status: "failed",
    duration_ms: durationMs,
    files_count: 0,
    error: String(error?.message ?? error).slice(0, 1000),
  });
}

export async function projectFilesForExport(projectId) {
  return loadProjectFiles(projectId);
}