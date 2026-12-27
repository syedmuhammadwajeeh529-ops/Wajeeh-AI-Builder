import { Router } from "express";
import { randomUUID } from "node:crypto";
import { getDatabasePool } from "../db.js";

const router = Router();
const DEFAULT_MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const MAX_UPLOAD_BYTES = (() => {
  const configured = Number.parseInt(process.env.UPLOAD_MAX_FILE_BYTES || "", 10);
  return Number.isSafeInteger(configured) && configured > 0
    ? Math.min(configured, 100 * 1024 * 1024)
    : DEFAULT_MAX_UPLOAD_BYTES;
})();
const MAX_EXTRACTED_TEXT_CHARS = 24_000;
const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "csv", "tsv", "json", "jsonl", "xml", "yaml", "yml",
  "html", "htm", "css", "scss", "less", "js", "jsx", "ts", "tsx", "mjs", "cjs",
  "py", "pyi", "java", "kt", "kts", "go", "rs", "c", "h", "cpp", "hpp", "cs",
  "php", "rb", "swift", "dart", "sh", "bash", "zsh", "ps1", "sql", "toml",
  "ini", "cfg", "conf", "env", "properties", "gradle", "dockerfile", "makefile",
  "gitignore", "log", "diff", "patch", "graphql", "gql", "vue", "svelte",
]);

function safeFilename(value) {
  let name = String(value || "upload").replace(/\\/g, "/").split("/").pop() || "upload";
  name = name.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 255);
  return name || "upload";
}

export function extractUploadText(buffer, filename, mimeType) {
  const extension = String(filename).toLowerCase().split(".").pop();
  const textualMime = /^text\//i.test(mimeType) ||
    /^(application\/(json|xml|javascript|x-yaml|yaml|sql)|text\/csv)$/i.test(mimeType) ||
    /\+(json|xml)$/i.test(mimeType);
  if (!textualMime && !TEXT_EXTENSIONS.has(extension)) return { text: null, truncated: false };
  if (buffer.includes(0)) return { text: null, truncated: false };
  const decoded = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
  const text = decoded.slice(0, MAX_EXTRACTED_TEXT_CHARS);
  return { text, truncated: decoded.length > text.length };
}

async function assertProjectOwner(connection, projectId, ownerId) {
  const [projects] = await connection.execute(
    "SELECT id FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ? LIMIT 1",
    [projectId, ownerId],
  );
  if (!projects.length) {
    const error = new Error("Project not found");
    error.status = 404;
    error.code = "PROJECT_NOT_FOUND";
    throw error;
  }
}

function metadata(row) {
  return {
    id: row.id,
    name: row.original_name,
    mimeType: row.mime_type,
    size: Number(row.byte_size),
    textAvailable: Boolean(row.text_content),
    textTruncated: Boolean(row.text_truncated),
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  };
}

router.post("/", (request, response, next) => {
  // Binary uploads use their own parser and configurable per-file ceiling.
  import("express").then(({ default: express }) => {
    express.raw({ type: "application/octet-stream", limit: MAX_UPLOAD_BYTES })(request, response, async (parseError) => {
      if (parseError) return next(parseError);
      try {
        if (!Buffer.isBuffer(request.body) || request.body.length === 0) {
          return response.status(400).json({ error: "Choose a non-empty file to upload.", code: "EMPTY_UPLOAD" });
        }
        const projectId = String(request.query.projectId || "");
        if (!projectId || projectId.length > 128) {
          return response.status(400).json({ error: "A project is required for this upload.", code: "PROJECT_REQUIRED" });
        }
        const filename = safeFilename(decodeURIComponent(String(request.get("x-file-name") || "upload")));
        const mimeType = String(request.get("content-type") || "application/octet-stream")
          .split(";")[0].trim().toLowerCase().slice(0, 127) || "application/octet-stream";
        const { text, truncated } = extractUploadText(request.body, filename, mimeType);
        const id = randomUUID();
        const pool = getDatabasePool();
        await assertProjectOwner(pool, projectId, request.user.id);
        await pool.execute(
          `INSERT INTO user_uploads
            (id, owner_id, project_id, original_name, mime_type, byte_size, content, text_content, text_truncated)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, request.user.id, projectId, filename, mimeType, request.body.length, request.body, text, truncated],
        );
        const [rows] = await pool.execute(
          "SELECT id, original_name, mime_type, byte_size, text_content, text_truncated, created_at FROM user_uploads WHERE id = ? AND owner_id = ?",
          [id, request.user.id],
        );
        return response.status(201).json(metadata(rows[0]));
      } catch (error) {
        return next(error);
      }
    });
  }).catch(next);
});

router.get("/:id", async (request, response, next) => {
  try {
    const [rows] = await getDatabasePool().execute(
      "SELECT original_name, content FROM user_uploads WHERE id = ? AND owner_id = ? LIMIT 1",
      [request.params.id, request.user.id],
    );
    if (!rows.length) return response.status(404).json({ error: "File not found", code: "UPLOAD_NOT_FOUND" });
    const filename = encodeURIComponent(rows[0].original_name).replace(/['()]/g, escape);
    response.setHeader("Content-Type", "application/octet-stream");
    response.setHeader("Content-Disposition", `attachment; filename="download"; filename*=UTF-8''${filename}`);
    response.setHeader("Content-Length", rows[0].content.length);
    response.setHeader("Cache-Control", "private, no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    return response.send(rows[0].content);
  } catch (error) {
    return next(error);
  }
});

router.delete("/:id", async (request, response, next) => {
  try {
    const [result] = await getDatabasePool().execute(
      "DELETE FROM user_uploads WHERE id = ? AND owner_id = ?",
      [request.params.id, request.user.id],
    );
    if (!result.affectedRows) return response.status(404).json({ error: "File not found", code: "UPLOAD_NOT_FOUND" });
    return response.json({ deleted: true });
  } catch (error) {
    return next(error);
  }
});

export default router;
