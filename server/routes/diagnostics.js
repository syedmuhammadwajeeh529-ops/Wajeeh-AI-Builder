import { Router } from "express";
import { getDatabasePool } from "../db.js";
import { analyzeProject } from "../diagnostics/analyze-project.js";

const router = Router();

function parse(value) {
  if (value && typeof value === "object") return value;
  if (typeof value === "string") {
    try { return JSON.parse(value); } catch { return {}; }
  }
  return {};
}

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

export default router;
