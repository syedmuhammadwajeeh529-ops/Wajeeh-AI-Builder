import { randomUUID } from "node:crypto";
import { getDatabasePool } from "../db.js";

export function creditError(code, message, status = 429) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

export function getUtcCreditPeriods(now = new Date()) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const pad = (value) => String(value).padStart(2, "0");
  const periodStart = `${year}-${pad(month + 1)}-01`;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const periodEnd = `${year}-${pad(month + 1)}-${pad(lastDay)}`;
  const usageDate = `${year}-${pad(month + 1)}-${pad(now.getUTCDate())}`;
  return { periodStart, periodEnd, usageDate };
}

function parseJson(value) {
  if (!value) return {};
  if (typeof value === "object") return value;
  try { return JSON.parse(value); } catch { return {}; }
}

async function ensureActivePlan(connection, userId, now) {
  // Serialize first-use provisioning for newly registered accounts.
  await connection.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", [userId]);
  let [rows] = await connection.execute(
    `SELECT p.id, p.code, p.name, p.monthly_message_credits, p.daily_message_limit,
            p.monthly_integration_credits
     FROM user_subscriptions s
     INNER JOIN subscription_plans p ON p.id = s.plan_id
     WHERE s.user_id = ? AND s.status = 'active'
       AND s.starts_at <= ? AND (s.ends_at IS NULL OR s.ends_at > ?)
       AND p.is_active = TRUE
     ORDER BY s.starts_at DESC LIMIT 1 FOR UPDATE`,
    [userId, now, now],
  );

  if (!rows[0]) {
    // New accounts created after the plan migration still receive the Free plan.
    await connection.execute(
      `INSERT INTO user_subscriptions (id, user_id, plan_id, status)
       SELECT ?, ?, p.id, 'active'
       FROM subscription_plans p
       WHERE p.code = 'free' AND p.is_active = TRUE
         AND NOT EXISTS (
           SELECT 1 FROM user_subscriptions s
           WHERE s.user_id = ? AND s.status = 'active'
             AND s.starts_at <= CURRENT_TIMESTAMP(3)
             AND (s.ends_at IS NULL OR s.ends_at > CURRENT_TIMESTAMP(3))
         )`,
      [randomUUID(), userId, userId],
    );
    [rows] = await connection.execute(
      `SELECT p.id, p.code, p.name, p.monthly_message_credits, p.daily_message_limit,
              p.monthly_integration_credits
       FROM user_subscriptions s
       INNER JOIN subscription_plans p ON p.id = s.plan_id
       WHERE s.user_id = ? AND s.status = 'active'
         AND s.starts_at <= ? AND (s.ends_at IS NULL OR s.ends_at > ?)
         AND p.is_active = TRUE
       ORDER BY s.starts_at DESC LIMIT 1 FOR UPDATE`,
      [userId, now, now],
    );
  }

  if (!rows[0]) {
    throw creditError("SUBSCRIPTION_UNAVAILABLE", "No active subscription is available for this account.", 403);
  }
  return rows[0];
}

async function ensurePeriod(connection, userId, creditType, plan, periods) {
  const granted = creditType === "message"
    ? Number(plan.monthly_message_credits)
    : Number(plan.monthly_integration_credits);
  await connection.execute(
    `INSERT INTO user_credit_periods
       (user_id, credit_type, period_start, period_end, granted_credits, used_credits)
     VALUES (?, ?, ?, ?, ?, 0)
     ON DUPLICATE KEY UPDATE
       granted_credits = GREATEST(used_credits, VALUES(granted_credits)),
       period_end = VALUES(period_end)`,
    [userId, creditType, periods.periodStart, periods.periodEnd, Math.max(0, granted)],
  );
  const [rows] = await connection.execute(
    `SELECT granted_credits, used_credits, period_start, period_end
     FROM user_credit_periods
     WHERE user_id = ? AND credit_type = ? AND period_start = ?
     FOR UPDATE`,
    [userId, creditType, periods.periodStart],
  );
  return rows[0];
}

async function ensureDailyUsage(connection, userId, usageDate) {
  await connection.execute(
    `INSERT INTO daily_message_usage (user_id, usage_date, messages_used)
     VALUES (?, ?, 0)
     ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)`,
    [userId, usageDate],
  );
  const [rows] = await connection.execute(
    "SELECT messages_used FROM daily_message_usage WHERE user_id = ? AND usage_date = ? FOR UPDATE",
    [userId, usageDate],
  );
  return Number(rows[0]?.messages_used || 0);
}

async function readSnapshot(connection, userId, now) {
  const plan = await ensureActivePlan(connection, userId, now);
  const periods = getUtcCreditPeriods(now);
  const messagePeriod = await ensurePeriod(connection, userId, "message", plan, periods);
  const integrationPeriod = await ensurePeriod(connection, userId, "integration", plan, periods);
  const dailyUsed = await ensureDailyUsage(connection, userId, periods.usageDate);
  const messageGranted = Number(messagePeriod.granted_credits);
  const messageUsed = Number(messagePeriod.used_credits);
  const integrationGranted = Number(integrationPeriod.granted_credits);
  const integrationUsed = Number(integrationPeriod.used_credits);
  return {
    plan: { code: plan.code, name: plan.name },
    period: { start: periods.periodStart, end: periods.periodEnd },
    messages: {
      granted: messageGranted,
      used: messageUsed,
      remaining: Math.max(0, messageGranted - messageUsed),
      daily_limit: Number(plan.daily_message_limit),
      used_today: dailyUsed,
      remaining_today: Math.max(0, Number(plan.daily_message_limit) - dailyUsed),
    },
    integrations: {
      granted: integrationGranted,
      used: integrationUsed,
      remaining: Math.max(0, integrationGranted - integrationUsed),
    },
  };
}

export async function getUsageSnapshot(userId, now = new Date()) {
  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    const snapshot = await readSnapshot(connection, String(userId), now);
    await connection.commit();
    return snapshot;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function consumeMessageCredit(userId, idempotencyKey, metadata = {}, now = new Date()) {
  const ownerId = String(userId);
  const key = String(idempotencyKey || "").trim();
  if (!key || key.length > 128) {
    throw creditError("INVALID_USAGE_KEY", "A valid usage key is required for AI requests.", 400);
  }

  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    // Lock the account before checking the idempotency key so concurrent
    // duplicate requests cannot both observe a missing ledger entry.
    await connection.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", [ownerId]);
    const [existing] = await connection.execute(
      "SELECT id FROM credit_ledger WHERE user_id = ? AND idempotency_key = ? LIMIT 1 FOR UPDATE",
      [ownerId, key],
    );
    if (existing.length) {
      const snapshot = await readSnapshot(connection, ownerId, now);
      await connection.commit();
      return { charged: false, usage: snapshot };
    }

    const plan = await ensureActivePlan(connection, ownerId, now);
    const periods = getUtcCreditPeriods(now);
    const monthly = await ensurePeriod(connection, ownerId, "message", plan, periods);
    const dailyUsed = await ensureDailyUsage(connection, ownerId, periods.usageDate);
    const monthlyRemaining = Number(monthly.granted_credits) - Number(monthly.used_credits);
    const dailyLimit = Number(plan.daily_message_limit);

    if (monthlyRemaining <= 0) {
      throw creditError("MESSAGE_CREDITS_EXHAUSTED", "You've used all message credits for this billing month. Upgrade your plan or wait for the next reset.");
    }
    if (dailyUsed >= dailyLimit) {
      throw creditError("DAILY_MESSAGE_LIMIT", "You've reached today's AI message limit. Your daily allowance resets at midnight UTC.");
    }

    await connection.execute(
      `UPDATE user_credit_periods
       SET used_credits = used_credits + 1
       WHERE user_id = ? AND credit_type = 'message' AND period_start = ?
         AND used_credits < granted_credits`,
      [ownerId, periods.periodStart],
    );
    await connection.execute(
      `UPDATE daily_message_usage SET messages_used = messages_used + 1
       WHERE user_id = ? AND usage_date = ?`,
      [ownerId, periods.usageDate],
    );
    const balanceAfter = monthlyRemaining - 1;
    await connection.execute(
      `INSERT INTO credit_ledger
       (id, user_id, credit_type, period_start, entry_type, amount, balance_after,
        idempotency_key, reference_type, reference_id, metadata)
       VALUES (?, ?, 'message', ?, 'consume', 1, ?, ?, 'ai_request', ?, CAST(? AS JSON))`,
      [
        randomUUID(), ownerId, periods.periodStart, balanceAfter, key,
        String(metadata.referenceId || "").slice(0, 128) || null,
        JSON.stringify({ ...metadata, usage_date: periods.usageDate }),
      ],
    );

    const snapshot = await readSnapshot(connection, ownerId, now);
    await connection.commit();
    return { charged: true, usage: snapshot };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function setGenerationAllowance(userId, idempotencyKey, plannedPaths) {
  const paths = Array.isArray(plannedPaths)
    ? [...new Set(plannedPaths.map((path) => String(path).trim()).filter(Boolean))]
    : [];
  if (!paths.length || paths.length > 10000) {
    throw creditError("INVALID_GENERATION_PLAN", "The generated file plan is not valid.", 400);
  }
  const maxFileRequests = Math.ceil(paths.length / 3) * 3;
  const initialAttempts = Object.fromEntries(paths.map((path) => [path, 0]));
  const [result] = await getDatabasePool().execute(
    `UPDATE credit_ledger
     SET metadata = JSON_SET(
       COALESCE(metadata, JSON_OBJECT()),
       '$.max_file_requests', ?,
       '$.file_requests_used', 0,
       '$.planned_paths', CAST(? AS JSON),
       '$.file_attempts', CAST(? AS JSON)
     )
     WHERE user_id = ? AND credit_type = 'message' AND entry_type = 'consume'
       AND idempotency_key = ?`,
    [maxFileRequests, JSON.stringify(paths), JSON.stringify(initialAttempts), String(userId), String(idempotencyKey)],
  );
  if (!result.affectedRows) {
    throw creditError("GENERATION_USAGE_SESSION_MISSING", "The generation usage session expired. Please create a new plan.", 409);
  }
  return { maxFileRequests, plannedFileCount: paths.length };
}

export async function claimGenerationFileBatch(userId, idempotencyKey, batchPaths, now = new Date()) {
  const ownerId = String(userId);
  const key = String(idempotencyKey || "").trim();
  const paths = Array.isArray(batchPaths)
    ? batchPaths.map((path) => String(path).trim()).filter(Boolean)
    : [];
  if (!key || key.length > 128 || !paths.length || paths.length > 3 || new Set(paths).size !== paths.length) {
    throw creditError("INVALID_GENERATION_USAGE_KEY", "Create a valid project plan before generating files.", 409);
  }

  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT id, metadata, created_at FROM credit_ledger
       WHERE user_id = ? AND credit_type = 'message' AND entry_type = 'consume'
         AND idempotency_key = ? LIMIT 1 FOR UPDATE`,
      [ownerId, key],
    );
    if (!rows.length) {
      throw creditError("INVALID_GENERATION_USAGE_KEY", "This file-generation session is not valid. Create a new project plan.", 409);
    }

    const metadata = parseJson(rows[0].metadata);
    const createdAt = rows[0].created_at instanceof Date ? rows[0].created_at : new Date(rows[0].created_at);
    const ageMs = now.getTime() - createdAt.getTime();
    const maxRequests = Number(metadata.max_file_requests || 0);
    const usedRequests = Number(metadata.file_requests_used || 0);
    const plannedPaths = Array.isArray(metadata.planned_paths) ? metadata.planned_paths : [];
    const attempts = metadata.file_attempts && typeof metadata.file_attempts === "object" ? metadata.file_attempts : {};
    if (
      metadata.operation !== "/plan" ||
      !Number.isFinite(ageMs) ||
      ageMs < 0 ||
      ageMs > 30 * 60 * 1000 ||
      maxRequests < 1 ||
      usedRequests >= maxRequests ||
      paths.some((path) => !plannedPaths.includes(path) || Number(attempts[path] || 0) >= 3)
    ) {
      throw creditError("GENERATION_USAGE_SESSION_EXPIRED", "This file-generation session has expired or reached its retry limit. Create a new project plan.", 409);
    }

    const [refunds] = await connection.execute(
      "SELECT id FROM credit_ledger WHERE user_id = ? AND idempotency_key = ? LIMIT 1",
      [ownerId, `refund:${key}`],
    );
    if (refunds.length) {
      throw creditError("GENERATION_USAGE_SESSION_REFUNDED", "This generation attempt was refunded. Create a new project plan to continue.", 409);
    }

    for (const path of paths) attempts[path] = Number(attempts[path] || 0) + 1;
    await connection.execute(
      `UPDATE credit_ledger
       SET metadata = JSON_SET(
         COALESCE(metadata, JSON_OBJECT()),
         '$.file_requests_used', ?,
         '$.file_attempts', CAST(? AS JSON)
       )
       WHERE id = ? AND user_id = ?`,
      [usedRequests + 1, JSON.stringify(attempts), rows[0].id, ownerId],
    );
    await connection.commit();
    return { usedRequests: usedRequests + 1, maxRequests };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function refundMessageCredit(userId, idempotencyKey, now = new Date()) {
  const ownerId = String(userId);
  const key = String(idempotencyKey || "").trim();
  if (!key || key.length > 128) return false;
  const refundKey = `refund:${key}`;
  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    const [consumed] = await connection.execute(
      `SELECT id, period_start, metadata FROM credit_ledger
       WHERE user_id = ? AND credit_type = 'message' AND entry_type = 'consume'
         AND idempotency_key = ? LIMIT 1 FOR UPDATE`,
      [ownerId, key],
    );
    if (!consumed.length) {
      await connection.commit();
      return false;
    }
    const [alreadyRefunded] = await connection.execute(
      "SELECT id FROM credit_ledger WHERE user_id = ? AND idempotency_key = ? LIMIT 1",
      [ownerId, refundKey],
    );
    if (alreadyRefunded.length) {
      await connection.commit();
      return false;
    }

    const periodStart = consumed[0].period_start;
    const metadata = parseJson(consumed[0].metadata);
    const usageDate = metadata.usage_date;
    await connection.execute(
      `UPDATE user_credit_periods SET used_credits = GREATEST(used_credits - 1, 0)
       WHERE user_id = ? AND credit_type = 'message' AND period_start = ?`,
      [ownerId, periodStart],
    );
    if (usageDate) {
      await connection.execute(
        `UPDATE daily_message_usage SET messages_used = GREATEST(messages_used - 1, 0)
         WHERE user_id = ? AND usage_date = ?`,
        [ownerId, usageDate],
      );
    }
    const [periodRows] = await connection.execute(
      `SELECT granted_credits, used_credits FROM user_credit_periods
       WHERE user_id = ? AND credit_type = 'message' AND period_start = ?`,
      [ownerId, periodStart],
    );
    const balanceAfter = periodRows.length
      ? Number(periodRows[0].granted_credits) - Number(periodRows[0].used_credits)
      : 0;
    await connection.execute(
      `INSERT INTO credit_ledger
       (id, user_id, credit_type, period_start, entry_type, amount, balance_after,
        idempotency_key, reference_type, reference_id, metadata)
       VALUES (?, ?, 'message', ?, 'refund', -1, ?, ?, 'ai_request', ?, CAST(? AS JSON))`,
      [
        randomUUID(), ownerId, periodStart, Math.max(0, balanceAfter), refundKey,
        key, JSON.stringify({ reason: "provider_error", refunded_request: key }),
      ],
    );
    await connection.commit();
    return true;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function getUsageHistory(userId, limit = 30) {
  const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 30, 1), 100);
  const [rows] = await getDatabasePool().execute(
    `SELECT credit_type, entry_type, amount, balance_after, reference_type,
            reference_id, metadata, created_at
     FROM credit_ledger WHERE user_id = ?
     ORDER BY created_at DESC LIMIT ?`,
    [String(userId), safeLimit],
  );
  return rows.map((row) => ({
    credit_type: row.credit_type,
    entry_type: row.entry_type,
    amount: Number(row.amount),
    balance_after: Number(row.balance_after),
    reference_type: row.reference_type,
    reference_id: row.reference_id,
    metadata: parseJson(row.metadata),
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  }));
}
