export async function assertProjectAllowance(connection, ownerId) {
  // Serialize project creation per account so concurrent requests cannot exceed
  // the Free allowance.
  await connection.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", [ownerId]);

  const [plans] = await connection.execute(
    `SELECT p.code FROM user_subscriptions s
     JOIN subscription_plans p ON p.id = s.plan_id
     WHERE s.user_id = ? AND s.status = 'active' AND p.is_active = TRUE
       AND s.starts_at <= UTC_TIMESTAMP(3)
       AND (s.ends_at IS NULL OR s.ends_at > UTC_TIMESTAMP(3))
     ORDER BY s.starts_at DESC LIMIT 1`,
    [ownerId],
  );

  // Accounts without a provisioned subscription default to Free.
  if (plans.length && plans[0].code !== "free") {
    return { planCode: plans[0].code, limit: null, current: null };
  }

  const [counts] = await connection.execute(
    "SELECT COUNT(*) AS total FROM app_records WHERE entity = 'Project' AND owner_id = ?",
    [ownerId],
  );
  const current = Number(counts[0]?.total || 0);
  if (current >= 25) {
    const error = new Error("The Free plan allows up to 25 projects. Delete a project to create another.");
    error.status = 429;
    error.code = "PROJECT_LIMIT";
    throw error;
  }
  return { planCode: "free", limit: 25, current };
}
