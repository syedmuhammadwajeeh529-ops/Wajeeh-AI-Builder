import { createHash, randomUUID } from "node:crypto";
import { createZip } from "../../src/lib/Zip.js";
import { getDatabasePool } from "../db.js";

const MAX_FILES = 1000;
const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;
const PRIVATE_FILE_NAMES = new Set([
  "id_rsa", "id_ed25519", "id_ecdsa", "id_dsa",
  ".npmrc", ".pypirc", ".netrc", ".git-credentials", ".htpasswd",
  "credentials", "credentials.json", "secrets.json", "secrets.yaml", "secrets.yml",
  "application_default_credentials.json",
]);

function artifactError(status, message, code) {
  return Object.assign(new Error(message), { status, code });
}

export function isDeployableSourcePath(path) {
  const normalized = String(path || "").replace(/\\/g, "/");
  const segments = normalized.split("/");
  const filename = segments.at(-1).toLowerCase();
  const lowerSegments = segments.map((segment) => segment.toLowerCase());
  if (!normalized || normalized.startsWith("/") || /^[a-z]:/i.test(normalized) ||
      normalized.includes("\0") || segments.some((segment) => !segment || segment === "." || segment === "..")) return false;
  if (lowerSegments.some((segment) => [".git", "node_modules", ".ssh", ".aws"].includes(segment))) return false;
  if (lowerSegments.some((segment, index) => segment === ".docker" && lowerSegments[index + 1] === "config.json")) return false;
  if (lowerSegments.some((segment, index) => segment === ".config" && lowerSegments[index + 1] === "gcloud" && lowerSegments[index + 2] === "application_default_credentials.json")) return false;
  if (filename === ".env" || (/^\.env\./.test(filename) && ![".env.example", ".env.sample", ".env.template"].includes(filename))) return false;
  if (/^service[-_.]?account.*\.json$/i.test(filename) || /^.*[-_.]service[-_.]?account.*\.json$/i.test(filename)) return false;
  if (PRIVATE_FILE_NAMES.has(filename) || /\.(pem|key|p12|pfx|ppk)$/i.test(filename)) return false;
  return true;
}

export async function createDeploymentArtifact(ownerId, projectId, sourceVersionId) {
  const db = getDatabasePool();
  const [versions] = await db.execute(
    "SELECT id FROM app_records WHERE entity = 'ProjectVersion' AND id = ? AND project_id = ? AND owner_id = ? LIMIT 1",
    [sourceVersionId, projectId, ownerId],
  );
  if (!versions.length) throw artifactError(404, "Project version not found", "PROJECT_VERSION_NOT_FOUND");

  const [snapshots] = await db.execute(
    "SELECT files FROM project_version_snapshots WHERE version_id = ? AND project_id = ? AND owner_id = ? LIMIT 1",
    [sourceVersionId, projectId, ownerId],
  );
  if (!snapshots.length) throw artifactError(409, "This project version has no source snapshot.", "VERSION_SNAPSHOT_REQUIRED");
  const files = typeof snapshots[0].files === "string" ? JSON.parse(snapshots[0].files) : snapshots[0].files;
  if (!Array.isArray(files) || files.length === 0) throw artifactError(422, "The source snapshot contains no files.", "EMPTY_PROJECT_SNAPSHOT");

  const entries = files
    .filter((file) => typeof file?.path === "string" && typeof file?.content === "string" && isDeployableSourcePath(file.path))
    .map((file) => ({ path: file.path, content: file.content }))
    .sort((a, b) => a.path.localeCompare(b.path, "en"));
  if (!entries.length) throw artifactError(422, "The source snapshot contains no deployable files.", "NO_DEPLOYABLE_FILES");
  if (entries.length > MAX_FILES) throw artifactError(413, "The project has too many files for a deployment artifact.", "ARTIFACT_FILE_LIMIT");

  const sourceBytes = entries.reduce((total, file) => total + Buffer.byteLength(file.content, "utf8"), 0);
  if (sourceBytes > MAX_ARCHIVE_BYTES) throw artifactError(413, "The project source exceeds the deployment artifact size limit.", "ARTIFACT_SIZE_LIMIT");

  let archive;
  try {
    const zip = createZip(entries);
    archive = Buffer.from(await zip.arrayBuffer());
  } catch (error) {
    throw artifactError(422, error.message, "INVALID_PROJECT_ARCHIVE");
  }
  if (archive.length > MAX_ARCHIVE_BYTES) throw artifactError(413, "The deployment archive exceeds the size limit.", "ARTIFACT_SIZE_LIMIT");

  const id = randomUUID();
  const sha256 = createHash("sha256").update(archive).digest("hex");
  try {
    await db.execute(
      "INSERT INTO deployment_artifacts (id, owner_id, project_id, source_version_id, sha256, byte_size, file_count, archive) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [id, ownerId, projectId, sourceVersionId, sha256, archive.length, entries.length, archive],
    );
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") throw artifactError(409, "An immutable artifact already exists for this project version.", "ARTIFACT_ALREADY_EXISTS");
    throw error;
  }
  return { id, ownerId, projectId, sourceVersionId, sha256, byteSize: archive.length, fileCount: entries.length };
}

export function deploymentArtifactMetadata(row) {
  return {
    id: row.id,
    projectId: row.project_id,
    sourceVersionId: row.source_version_id,
    sha256: row.sha256,
    byteSize: Number(row.byte_size),
    fileCount: Number(row.file_count),
    createdAt: row.created_at,
  };
}
