import { randomUUID } from "node:crypto";

export async function assertActiveProjectQuota(connection, userId) {
  const ownerId = String(userId);
  // Lock the account row so two simultaneous project creations cannot both
  // observe the same remaining slot and exceed the plan limit.
  await connection.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", [ownerId]);
  const [subscriptions] = await connection.execute(
    `SELECT p.active_project_limit
     FROM user_subscriptions s
     INNER JOIN subscription_plans p ON p.id = s.plan_id
     WHERE s.user_id = ? AND s.status = 'active'
       AND s.starts_at <= CURRENT_TIMESTAMP(3)
       AND (s.ends_at IS NULL OR s.ends_at > CURRENT_TIMESTAMP(3))
     ORDER BY s.starts_at DESC LIMIT 1 FOR UPDATE`,
    [ownerId],
  );
  let limit = subscriptions[0] ? Number(subscriptions[0].active_project_limit) : null;
  if (limit === null) {
    const [plans] = await connection.execute(
      "SELECT id, active_project_limit FROM subscription_plans WHERE code = 'free' AND is_active = TRUE LIMIT 1",
    );
    if (!plans[0]) {
      const error = new Error("The Free subscription plan is not configured.");
      error.status = 503;
      error.code = "SUBSCRIPTION_PLAN_MISSING";
      throw error;
    }
    await connection.execute(
      "INSERT INTO user_subscriptions (id, user_id, plan_id, status) VALUES (?, ?, ?, 'active')",
      [randomUUID(), ownerId, plans[0].id],
    );
    limit = Number(plans[0].active_project_limit);
  }
  const [counts] = await connection.execute(
    "SELECT COUNT(*) AS total FROM app_records WHERE entity = 'Project' AND owner_id = ?",
    [ownerId],
  );
  const active = Number(counts[0]?.total ?? 0);
  if (active >= limit) {
    const error = new Error(`You have reached your plan's limit of ${limit} active projects. Delete a project before creating another.`);
    error.status = 403;
    error.code = "ACTIVE_PROJECT_LIMIT_REACHED";
    error.details = { limit, active, available: 0 };
    throw error;
  }
  return { limit, active, available: limit - active };
}
