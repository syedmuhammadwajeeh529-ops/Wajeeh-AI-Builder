import { appData } from "@/api/appData";
import { detectLanguage } from "@/lib/languages";
import { baseName } from "@/lib/tree";
import { createZip, downloadBlob } from "@/lib/Zip";
import { PROVIDER_CATALOG } from "@/lib/ai/providers";

const PAGE_SIZE = 200;

export async function loadProjectFiles(projectId) {
  const files = [];
  let cursor;
  for (let page = 0; page < 12; page += 1) {
    const result = await appData.entities.ProjectFile.filter(
      { project_id: projectId },
      { limit: PAGE_SIZE, cursor },
    );
    const items = Array.isArray(result) ? result : (result.items ?? []);
    files.push(...items);
    if (Array.isArray(result) || !result.has_more) break;
    cursor = result.next_cursor;
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

export async function applyFileChanges(projectId, changes) {
  const existing = await loadProjectFiles(projectId);
  const byPath = new Map(existing.map((file) => [file.path, file]));
  let created = 0;
  let updated = 0;
  let deleted = 0;

  // The model can return a path with a folder prefix; match it to a real file
  // before creating a duplicate.
  // Matching by bare file name is a last resort for writes; a delete must hit the
  // exact file, never a same-named file in another folder.
  const findExisting = (path, allowBareName = true) =>
    byPath.get(path) ??
    existing.find((file) => path.endsWith(`/${file.path}`)) ??
    (allowBareName
      ? existing.find((file) => file.kind !== "folder" && file.path.split("/").pop() === path.split("/").pop())
      : undefined);

  for (const change of changes) {
    const current = findExisting(change.path, change.action !== "delete");
    if (change.action === "delete") {
      if (current) {
        await appData.entities.ProjectFile.delete(current.id);
        deleted += 1;
      }
      continue;
    }
    const content = change.content ?? "";
    if (current) {
      await appData.entities.ProjectFile.update(current.id, {
        content,
        size: content.length,
        language: detectLanguage(change.path),
        kind: "file",
      });
      updated += 1;
    } else {
      await appData.entities.ProjectFile.create({
        project_id: projectId,
        path: change.path,
        name: baseName(change.path),
        kind: "file",
        language: detectLanguage(change.path),
        content,
        size: content.length,
      });
      created += 1;
    }
  }

  const total = await appData.entities.ProjectFile.count({ project_id: projectId });
  await appData.entities.Project.update(projectId, { file_count: total });
  return { created, updated, deleted };
}

export async function recordVersion(project, { label, summary, changedFiles = [], source = "manual" }) {
  const nextVersion = (project.version || 0) + 1;
  const filesCount = await appData.entities.ProjectFile.count({ project_id: project.id });
  await appData.entities.ProjectVersion.create({
    project_id: project.id,
    version_number: nextVersion,
    label,
    summary,
    files_count: filesCount,
    changed_files: changedFiles.slice(0, 40),
    source,
  });
  await appData.entities.Project.update(project.id, { version: nextVersion });
  return nextVersion;
}

export async function duplicateProject(project) {
  const copy = await appData.entities.Project.create({
    name: `${project.name} (copy)`,
    description: project.description,
    idea: project.idea,
    stack_mode: project.stack_mode,
    stack_label: project.stack_label,
    tech_tags: project.tech_tags ?? [],
    app_type: project.app_type,
    language: project.language,
    framework: project.framework,
    frontend: project.frontend,
    backend: project.backend,
    database: project.database,
    auth_system: project.auth_system,
    styling: project.styling,
    deployment: project.deployment,
    custom_stack: project.custom_stack,
    status: project.status === "generating" ? "draft" : project.status,
    architecture: project.architecture,
    assumptions: project.assumptions,
    incompatibilities: project.incompatibilities,
    run_instructions: project.run_instructions,
    previewable: project.previewable,
    file_count: project.file_count ?? 0,
    version: project.version ?? 0,
    ai_provider: project.ai_provider,
    ai_model: project.ai_model,
    last_generated_at: project.last_generated_at,
  });

  const files = await loadProjectFiles(project.id);
  if (files.length) {
    await appData.entities.ProjectFile.bulkCreate(
      files
        .filter((file) => file.kind !== "folder")
        .map((file) => ({
          project_id: copy.id,
          path: file.path,
          name: file.name ?? baseName(file.path),
          kind: "file",
          language: file.language ?? detectLanguage(file.path),
          content: file.content ?? "",
          size: file.size ?? (file.content ?? "").length,
        })),
    );
    await appData.entities.ProjectVersion.create({
      project_id: copy.id,
      version_number: 1,
      label: "Duplicated",
      summary: `Copied from ${project.name}`,
      files_count: files.length,
      changed_files: files.slice(0, 40).map((file) => file.path),
      source: "generation",
    });
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event("wajeeh:credits-updated"));
  return copy;
}

export async function deleteProject(project) {
  await Promise.all([
    appData.entities.ProjectFile.deleteMany({ project_id: project.id }),
    appData.entities.ChatMessage.deleteMany({ project_id: project.id }),
    appData.entities.ChatConversation.deleteMany({ project_id: project.id }),
    appData.entities.ProjectVersion.deleteMany({ project_id: project.id }),
    appData.entities.GenerationHistory.deleteMany({ project_id: project.id }),
  ]);
  await appData.entities.Project.delete(project.id);
  if (typeof window !== "undefined") window.dispatchEvent(new Event("wajeeh:credits-updated"));
}

export async function exportProjectZip(project, files) {
  const entries = files
    .filter((file) => file.kind !== "folder" && file.path)
    .map((file) => ({ path: file.path, content: file.content ?? "" }));
  if (!entries.length) throw new Error("This project has no files to export yet.");
  const slug = (project.name || "project")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const archive = createZip(entries);
  const response = await fetch("/api/credits/zip-download", {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    },
    body: JSON.stringify({ project_id: project.id }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || "The ZIP download could not be authorised.");
    error.code = result.code;
    error.details = result.details;
    throw error;
  }
  window.dispatchEvent(new Event("wajeeh:credits-updated"));
  downloadBlob(archive, `${slug || "project"}.zip`);
  return entries.length;
}

export async function ensureProviderConfigs() {
  const existing = await appData.entities.AIProviderConfig.list({ limit: 50 });
  const list = Array.isArray(existing) ? existing : (existing.items ?? []);
  const supportedKeys = new Set(PROVIDER_CATALOG.map((provider) => provider.key));
  const byKey = new Map(list.filter((config) => supportedKeys.has(config.provider_key)).map((config) => [config.provider_key, config]));
  const created = [];

  for (const provider of PROVIDER_CATALOG) {
    if (byKey.has(provider.key)) continue;
    const record = await appData.entities.AIProviderConfig.create({
      provider_key: provider.key,
      display_name: provider.name,
      category: provider.category,
      model: provider.defaultModel || "",
      base_url: provider.defaultBaseUrl || "",
      api_key_secret_name: provider.apiKeyEnv || "",
      status: provider.requiresKey || provider.requiresBaseUrl ? "unconfigured" : "active",
      is_default: provider.key === "gemini",
      notes: provider.description,
    });
    created.push(record);
    byKey.set(provider.key, record);
  }

  return [...byKey.values()].sort(
    (a, b) => PROVIDER_CATALOG.findIndex((p) => p.key === a.provider_key) - PROVIDER_CATALOG.findIndex((p) => p.key === b.provider_key),
  );
}