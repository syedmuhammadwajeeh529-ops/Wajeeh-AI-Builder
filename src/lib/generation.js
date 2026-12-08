import { dataClient } from "@/api/dataClient";
import { generateFileBatch, planProject } from "@/lib/ai-fns";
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
export async function generateProjectContent({ project, providerKey, model, baseUrl, onProgress = () => {} }) {
  const stack = stackBrief(project);

  onProgress({ phase: "planning", message: "Analysing the brief and designing the architecture", percent: 6 });
  const { plan } = await planProject({
    data: { idea: project.idea, name: project.name, stack, providerKey, model, baseUrl },
  });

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
    const result = await generateFileBatch({
      data: {
        projectName: plan.project_name || project.name,
        stack,
        architecture: plan.architecture,
        allPaths,
        batch,
        providerKey,
        model,
        baseUrl,
      },
    });
    generated.push(...result.files);
    onProgress({
      phase: "files",
      message: `${generated.length} of ${plan.files.length} files written`,
      percent: 18 + Math.round(((index + 1) / batches.length) * 68),
      plan,
    });
  }

  const byPath = new Map(generated.map((file) => [file.path, file.content]));
  const files = plan.files
    .filter((file) => byPath.has(file.path) && byPath.get(file.path).trim().length > 0)
    .map((file) => ({ path: file.path, content: byPath.get(file.path), language: detectLanguage(file.path) }));

  return { plan, files };
}

export async function persistGeneration({ project, plan, files, providerKey, model, durationMs, startedAt }) {
  await dataClient.entities.ProjectFile.deleteMany({ project_id: project.id });
  await dataClient.entities.ProjectFile.bulkCreate(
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
  const updated = await dataClient.entities.Project.update(project.id, {
    name: project.name,
    status: "generated",
    architecture: plan.architecture,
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

  await dataClient.entities.ProjectVersion.create({
    project_id: project.id,
    version_number: 1,
    label: "Initial generation",
    summary: plan.architecture?.slice(0, 500) ?? "",
    files_count: files.length,
    changed_files: files.slice(0, 40).map((file) => file.path),
    source: "generation",
  });

  await dataClient.entities.GenerationHistory.create({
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

  return updated;
}

export async function recordGenerationFailure({ project, providerKey, model, durationMs, error }) {
  await dataClient.entities.Project.update(project.id, { status: "failed" });
  await dataClient.entities.GenerationHistory.create({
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