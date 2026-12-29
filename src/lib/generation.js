import { checkpointFiles, pendingCheckpointFiles, checkpointBatchOperations } from "@/lib/generation-checkpoint";
import { recordVersion } from "@/lib/projectData";
import { appData } from "@/api/appData";
import { generateFileBatch, finalizeGenerationUsage } from "@/lib/ai-fns";
import { stackBrief } from "@/lib/stackPreset";
import { detectLanguage } from "@/lib/languages";
import { baseName } from "@/lib/tree";
import { loadProjectFiles } from "@/lib/projectData";

const BATCH_SIZE = 3;\nconst MAX_REFERENCE_FILES = 4;\nconst MAX_REFERENCE_FILE_CHARS = 5000;

function throwIfGenerationCancelled(signal, shouldPause = () => false) {
  if (!signal?.aborted && !shouldPause()) return;
  const error = new Error("Generation was paused by the user.");
  error.name = "AbortError";
  error.code = "AI_GENERATION_CANCELLED";
  throw error;
}

export function chunk(items, size) {
  const batches = [];
  for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size));
  return batches;
}

/**
 * Runs the generation workflow: plan the architecture, then write the files in
 * batches so a large project never depends on one huge model response.
 */
export async function generateProjectContent({ project, plan, providerKey, model, baseUrl, usageKey, jobId, signal, shouldPause = () => false, checkpoint = false, onProgress = () => {} }) {
  const stack = stackBrief(project);
  if (!plan?.files?.length) throw new Error("An approved file plan is required before generation.");

  onProgress({
    phase: "planned",
    message: `Architecture ready — ${plan.files.length} files planned`,
    percent: 18,
    plan,
  });

  const saved = checkpoint ? await loadProjectFiles(project.id) : [];
  const generated = checkpointFiles(plan.files, saved);
  const batches = chunk(pendingCheckpointFiles(plan.files, saved), BATCH_SIZE);
  const allPaths = plan.files.map((file) => file.path);

  for (let index = 0; index < batches.length; index += 1) {
    throwIfGenerationCancelled(signal, shouldPause);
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
      throwIfGenerationCancelled(signal, shouldPause);
      const result = await generateFileBatch({
        data: {
          projectName: plan.project_name || project.name,
          stack,
          architecture: plan.architecture,
          allPaths,
          batch: remaining,\n          referenceFiles: generated.slice(-MAX_REFERENCE_FILES).map((file) => ({\n            path: file.path,\n            content: file.content.slice(0, MAX_REFERENCE_FILE_CHARS),\n          })),
          providerKey,
          model,
          baseUrl,
          usageKey,
          jobId,
        },
        signal,
      });
      throwIfGenerationCancelled(signal);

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

    const written = batch.map((file) => ({ path: file.path, content: completed.get(file.path) }));
    if (checkpoint) {
      // Re-read immediately before writing. If a previous attempt was interrupted
      // halfway through persistence, update its saved paths and insert only the
      // paths that are still missing.
      const savedNow = await loadProjectFiles(project.id);
      const { updates, creates } = checkpointBatchOperations(written, savedNow);
      for (const { id, file } of updates) {
        await appData.entities.ProjectFile.update(id, {
          content: file.content, size: file.content.length, kind: "file",
          language: detectLanguage(file.path), name: baseName(file.path),
        });
      }
      if (creates.length) {
        await appData.entities.ProjectFile.bulkCreate(creates.map((file) => ({
          project_id: project.id, path: file.path, name: baseName(file.path), kind: "file",
          language: detectLanguage(file.path), content: file.content, size: file.content.length,
        })));
      }
    }
    generated.push(...written);
    onProgress({
      phase: "files",
      message: `${generated.length} of ${plan.files.length} files written`,
      percent: 18 + Math.round(((index + 1) / batches.length) * 68),
      plan,
    });
  }

  throwIfGenerationCancelled(signal, shouldPause);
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

export async function persistGeneration({ project, plan, files, providerKey, model, durationMs, startedAt, usageKey, signal, shouldPause = () => false, checkpoint = false }) {
  if (!checkpoint) {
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

  }

  throwIfGenerationCancelled(signal, shouldPause);
  const tags = (plan.tech_tags?.length ? plan.tech_tags : project.tech_tags) ?? [];
  const updated = await appData.entities.Project.update(project.id, {
    name: project.name,
    status: "generated",
    architecture: plan.architecture,
    assumptions: plan.assumptions,
    incompatibilities: plan.incompatibilities,
    run_instructions: plan.run_instructions,
    previewable: plan.previewable,
    tech_tags: tags,
    file_count: files.length,
    version: 0,
    ai_provider: providerKey || "gemini",
    ai_model: model || "gemini-3.8-flash",
    last_generated_at: new Date().toISOString(),
  });

  throwIfGenerationCancelled(signal, shouldPause);
  await recordVersion(updated, {
    label: "Initial generation",
    summary: plan.architecture?.slice(0, 500) ?? "",
    changedFiles: files.map((file) => file.path),
    source: "generation",
  });

  throwIfGenerationCancelled(signal, shouldPause);
  await appData.entities.GenerationHistory.create({
    project_id: project.id,
    project_name: project.name,
    prompt: project.idea,
    stack_label: project.stack_label || project.language || "",
    provider: providerKey || "gemini",
    model: model || "gemini-3.8-flash",
    status: "success",
    duration_ms: durationMs,
    files_count: files.length,
  });

  // Close the billing session only after all project data and history are saved.
  // If persistence fails, the checkpoint remains resumable within its session window.
  if (usageKey) await finalizeGenerationUsage({ data: { usageKey } });
  if (checkpoint) {
    await appData.entities.Project.update(project.id, { generation_checkpoint: null });
  }
  return updated;
}

export async function recordGenerationCancellation({ project }) {
  await appData.entities.Project.update(project.id, { status: "paused" });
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