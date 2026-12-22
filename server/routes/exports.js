import { Router } from "express";
import { getDatabasePool } from "../db.js";

const router = Router();

export function exportPeriod(now = new Date()) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  return {
    start: `${year}-${String(month + 1).padStart(2, "0")}-01`,
    resets_at: new Date(Date.UTC(year, month + 1, 1)).toISOString(),
  };
}

// A successful request reserves one export, regardless of project identity.
// Count on the server, not in browser storage, so devices share the allowance.
export async function exportUsage(userId, projectId = null, now = new Date()) {
  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", [userId]);
    const [plans] = await connection.execute(
      `SELECT p.code FROM user_subscriptions s JOIN subscription_plans p ON p.id = s.plan_id
       WHERE s.user_id = ? AND s.status = 'active' AND p.is_active = TRUE
         AND s.starts_at <= UTC_TIMESTAMP(3) AND (s.ends_at IS NULL OR s.ends_at > UTC_TIMESTAMP(3))
       ORDER BY s.starts_at DESC LIMIT 1`, [userId]);
    const limit = !plans.length || plans[0].code === "free" ? 50 : null;
    const period = exportPeriod(now);
    await connection.execute(
      "INSERT INTO monthly_project_exports (user_id, period_start, exports_used) VALUES (?, ?, 0) ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)",
      [userId, period.start]);
    const [rows] = await connection.execute(
      "SELECT exports_used FROM monthly_project_exports WHERE user_id = ? AND period_start = ? FOR UPDATE",
      [userId, period.start]);
    let used = Number(rows[0].exports_used);
    if (projectId !== null) {
      const [projects] = await connection.execute(
        "SELECT id FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ? LIMIT 1",
        [projectId, userId]);
      if (!projects.length) {
        const error = new Error("Project not found");
        error.status = 404;
        throw error;
      }
      if (limit !== null && used >= limit) {
        const error = new Error("You have used all 50 source exports for this month.");
        error.status = 429;
        error.code = "EXPORT_LIMIT";
        throw error;
      }
      await connection.execute(
        "UPDATE monthly_project_exports SET exports_used = exports_used + 1 WHERE user_id = ? AND period_start = ?",
        [userId, period.start]);
      used += 1;
    }
    await connection.commit();
    return { limit, used, remaining: limit === null ? null : Math.max(0, limit - used), ...period };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

router.get("/", async (request, response, next) => {
  try { response.json(await exportUsage(String(request.user.id))); } catch (error) { next(error); }
});
router.post("/:projectId", async (request, response, next) => {
  try { response.json(await exportUsage(String(request.user.id), request.params.projectId)); } catch (error) { next(error); }
});
export default router;
