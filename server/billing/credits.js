import { randomUUID } from "node:crypto";
import { getDatabasePool } from "../db.js";

const GENERATION_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FILE_ATTEMPTS = 6;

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

function roundCredit(value) {
  return Math.round((Number(value) + Number.EPSILON) * 10) / 10;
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
      `INSERT INTO user_subscriptions (id, user_id, plan_id, status, starts_at)
       SELECT ?, ?, p.id, 'active', ?
       FROM subscription_plans p
       WHERE p.code = 'free' AND p.is_active = TRUE
         AND NOT EXISTS (
           SELECT 1 FROM user_subscriptions s
           WHERE s.user_id = ? AND s.status = 'active'
             AND s.starts_at <= ?
             AND (s.ends_at IS NULL OR s.ends_at > ?)
         )`,
      [randomUUID(), userId, now, userId, now, now],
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
       granted_credits = IF(credit_type = 'message', VALUES(granted_credits), GREATEST(used_credits, VALUES(granted_credits))),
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
    period: {
      start: periods.periodStart,
      end: periods.periodEnd,
      daily_resets_at: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString(),
      monthly_resets_at: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString(),
    },
    messages: {
      granted: messageGranted,
      used: messageUsed,
      remaining: roundCredit(messageGranted - messageUsed),
      daily_limit: Number(plan.daily_message_limit),
      used_today: dailyUsed,
      remaining_today: roundCredit(Number(plan.daily_message_limit) - dailyUsed),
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
  if (!key || key.length > 128) throw creditError("INVALID_USAGE_KEY", "A valid usage key is required for AI requests.", 400);
  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", [ownerId]);
    const [existing] = await connection.execute(
      "SELECT id, entry_type FROM credit_ledger WHERE user_id = ? AND idempotency_key = ? LIMIT 1 FOR UPDATE",
      [ownerId, key],
    );
    if (existing.length) {
      if (existing[0].entry_type !== "session") throw creditError("USAGE_KEY_ALREADY_FINALIZED", "This AI usage key has already been used.", 409);
      const snapshot = await readSnapshot(connection, ownerId, now);
      await connection.commit();
      return { charged: false, usage: snapshot };
    }
    const plan = await ensureActivePlan(connection, ownerId, now);
    const periods = getUtcCreditPeriods(now);
    const monthly = await ensurePeriod(connection, ownerId, "message", plan, periods);
    const dailyUsed = await ensureDailyUsage(connection, ownerId, periods.usageDate);
    const monthlyRemaining = Number(monthly.granted_credits) - Number(monthly.used_credits);
    const dailyRemaining = Number(plan.daily_message_limit) - dailyUsed;
    if (monthlyRemaining <= 0) {
      throw creditError("MESSAGE_CREDITS_EXHAUSTED", "You've used all message credits for this billing month. Your monthly allowance resets at the next scheduled renewal.");
    }
    if (dailyRemaining <= 0) {
      throw creditError("DAILY_MESSAGE_LIMIT", "You've used all of today's message credits. Your daily allowance resets at the next scheduled renewal.");
    }
    const sessionMetadata = {
      ...metadata,
      operation: String(metadata.operation || "ai_request"),
      usage_date: periods.usageDate,
      input_tokens: 0,
      output_tokens: 0,
      total_tokens: 0,
      cost_usd: 0,
      charged_credits: 0,
      finalized: false,
    };
    await connection.execute(
      `INSERT INTO credit_ledger
       (id, user_id, credit_type, period_start, entry_type, amount, balance_after,
        idempotency_key, reference_type, reference_id, metadata)
       VALUES (?, ?, 'message', ?, 'session', 0, ?, ?, 'ai_request', ?, CAST(? AS JSON))`,
      [randomUUID(), ownerId, periods.periodStart, monthlyRemaining, key,
        String(metadata.referenceId || "").slice(0, 128) || null, JSON.stringify(sessionMetadata)],
    );
    const snapshot = await readSnapshot(connection, ownerId, now);
    await connection.commit();
    return { charged: false, usage: snapshot, sessionCreated: true };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

const DEFAULT_TOKEN_PRICING = {
  gemini: {
    "gemini-3.8-flash": [
      { effectiveUntil: "2026-12-31", input: 0.75, cachedInput: 0.075, output: 3.75 },
      { effectiveFrom: "2027-01-01", input: 1.5, cachedInput: 0.15, output: 7.5 },
    ],
  },
};

export function calculateMessageUsageCost({ providerKey, model, inputTokens, outputTokens, cachedInputTokens = 0 }, env = process.env, now = new Date()) {
  let configured = {};
  try { configured = JSON.parse(env.AI_TOKEN_PRICING_JSON || "{}"); }
  catch { throw creditError("AI_TOKEN_PRICING_INVALID", "AI token pricing configuration is invalid.", 503); }
  const candidate = configured?.[providerKey]?.[model] ?? DEFAULT_TOKEN_PRICING?.[providerKey]?.[model];
  const date = now.toISOString().slice(0, 10);
  const rates = Array.isArray(candidate)
    ? candidate.find((entry) => (!entry.effectiveFrom || date >= entry.effectiveFrom) &&
        (!entry.effectiveUntil || date <= entry.effectiveUntil))
    : candidate;
  if (!rates || !Number.isFinite(Number(rates.input)) || !Number.isFinite(Number(rates.output)) ||
      Number(rates.input) < 0 || Number(rates.output) < 0 ||
      (rates.cachedInput !== undefined && (!Number.isFinite(Number(rates.cachedInput)) || Number(rates.cachedInput) < 0))) {
    throw creditError("AI_TOKEN_PRICING_UNAVAILABLE", `Token pricing is not configured for ${providerKey}/${model}. Configure AI_TOKEN_PRICING_JSON before using this model.`, 503);
  }
  const creditUsd = Number(env.MESSAGE_CREDIT_USD_VALUE || "0.01");
  if (!Number.isFinite(creditUsd) || creditUsd <= 0) {
    throw creditError("MESSAGE_CREDIT_VALUE_INVALID", "MESSAGE_CREDIT_USD_VALUE must be a positive USD amount.", 503);
  }
  const cachedTokens = Math.min(inputTokens, Math.max(0, Number(cachedInputTokens) || 0));
  const uncachedInputTokens = inputTokens - cachedTokens;
  const costUsd = (uncachedInputTokens * Number(rates.input) +
    cachedTokens * Number(rates.cachedInput ?? rates.input) +
    outputTokens * Number(rates.output)) / 1_000_000;
  return { costUsd, creditUsd, credits: Math.round((costUsd / creditUsd) * 10) / 10, rates };
}

export async function recordMessageUsage(userId, idempotencyKey, usage, callId = randomUUID(), now = new Date()) {
  const ownerId = String(userId);
  const key = String(idempotencyKey || "").trim();
  const inputTokens = Number(usage?.inputTokens);
  const outputTokens = Number(usage?.outputTokens);
  const cachedInputTokens = Number(usage?.cachedInputTokens ?? 0);
  if (!key || !Number.isSafeInteger(inputTokens) || inputTokens < 0 ||
      !Number.isSafeInteger(outputTokens) || outputTokens < 0 ||
      !Number.isSafeInteger(cachedInputTokens) || cachedInputTokens < 0 || cachedInputTokens > inputTokens) {
    throw creditError("INVALID_AI_USAGE", "The provider returned invalid token usage.", 502);
  }
  const priced = calculateMessageUsageCost({ ...usage, inputTokens, outputTokens, cachedInputTokens }, process.env, now);
  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", [ownerId]);
    const [sessions] = await connection.execute(
      `SELECT id, period_start, metadata FROM credit_ledger
       WHERE user_id = ? AND credit_type = 'message' AND entry_type = 'session'
         AND idempotency_key = ? LIMIT 1 FOR UPDATE`,
      [ownerId, key],
    );
    if (!sessions.length) throw creditError("AI_USAGE_SESSION_MISSING", "The AI usage session is missing or expired. Start a new request.", 409);
    const session = sessions[0];
    const metadata = parseJson(session.metadata);
    if (metadata.finalized) throw creditError("AI_USAGE_SESSION_FINALIZED", "This AI usage session is already complete.", 409);
    const callIds = Array.isArray(metadata.usage_call_ids) ? metadata.usage_call_ids : [];
    if (callIds.includes(String(callId))) {
      await connection.commit();
      return { inputTokens: Number(metadata.input_tokens || 0), outputTokens: Number(metadata.output_tokens || 0),
        costUsd: Number(metadata.cost_usd || 0), chargedCredits: Number(metadata.charged_credits || 0), duplicate: true };
    }
    const inputTotal = Number(metadata.input_tokens || 0) + inputTokens;
    const cachedInputTotal = Number(metadata.cached_input_tokens || 0) + cachedInputTokens;
    const outputTotal = Number(metadata.output_tokens || 0) + outputTokens;
    const costTotal = Number(metadata.cost_usd || 0) + priced.costUsd;
    const targetCredits = Math.round((costTotal / priced.creditUsd) * 10) / 10;
    const previousCredits = Number(metadata.charged_credits || 0);
    const delta = Math.max(0, Math.round((targetCredits - previousCredits) * 10) / 10);
    const periods = getUtcCreditPeriods(now);
    const [periodRows] = await connection.execute(
      `SELECT granted_credits, used_credits FROM user_credit_periods
       WHERE user_id = ? AND credit_type = 'message' AND period_start = ? FOR UPDATE`,
      [ownerId, session.period_start],
    );
    if (!periodRows.length) throw creditError("MESSAGE_CREDIT_PERIOD_MISSING", "The message credit period could not be found.", 500);
    const usedAfter = Number(periodRows[0].used_credits) + delta;
    await connection.execute(
      `UPDATE user_credit_periods SET used_credits = ?
       WHERE user_id = ? AND credit_type = 'message' AND period_start = ?`,
      [usedAfter, ownerId, session.period_start],
    );
    if (delta > 0) {
      await connection.execute(
        `UPDATE daily_message_usage SET messages_used = messages_used + ?
         WHERE user_id = ? AND usage_date = ?`,
        [delta, ownerId, metadata.usage_date || periods.usageDate],
      );
      await connection.execute(
        `INSERT INTO credit_ledger
         (id, user_id, credit_type, period_start, entry_type, amount, balance_after,
          idempotency_key, reference_type, reference_id, metadata)
         VALUES (?, ?, 'message', ?, 'consume', ?, ?, ?, 'ai_completion', ?, CAST(? AS JSON))`,
        [randomUUID(), ownerId, session.period_start, delta,
          Number(periodRows[0].granted_credits) - usedAfter,
          `usage:${key}:${callId}`, key,
          JSON.stringify({ provider: usage.providerKey, model: usage.model, input_tokens: inputTokens,
            output_tokens: outputTokens, cached_input_tokens: cachedInputTokens,
          cost_usd: priced.costUsd, credit_usd_value: priced.creditUsd })],
      );
    }
    const nextMetadata = {
      ...metadata, input_tokens: inputTotal, cached_input_tokens: cachedInputTotal,
      output_tokens: outputTotal, total_tokens: inputTotal + outputTotal, cost_usd: costTotal,
      charged_credits: targetCredits, last_provider: usage.providerKey,
      last_model: usage.model, last_usage_at: now.toISOString(),
      usage_call_ids: [...callIds, String(callId)].slice(-15000),
    };
    await connection.execute("UPDATE credit_ledger SET metadata = CAST(? AS JSON) WHERE id = ? AND user_id = ?",
      [JSON.stringify(nextMetadata), session.id, ownerId]);
    await connection.commit();
    return { inputTokens: inputTotal, outputTokens: outputTotal, costUsd: costTotal, chargedCredits: targetCredits };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function finalizeMessageUsage(userId, idempotencyKey, now = new Date()) {
  const ownerId = String(userId);
  const key = String(idempotencyKey || "").trim();
  if (!key || key.length > 128) return false;
  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT id, metadata FROM credit_ledger
       WHERE user_id = ? AND credit_type = 'message' AND entry_type = 'session'
         AND idempotency_key = ? LIMIT 1 FOR UPDATE`,
      [ownerId, key],
    );
    if (!rows.length) { await connection.commit(); return false; }
    const metadata = parseJson(rows[0].metadata);
    if (!metadata.finalized) {
      await connection.execute("UPDATE credit_ledger SET metadata = JSON_SET(COALESCE(metadata, JSON_OBJECT()), '$.finalized', TRUE, '$.finalized_at', ?) WHERE id = ?",
        [now.toISOString(), rows[0].id]);
    }
    await connection.commit();
    return true;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function setGenerationAllowance(userId, idempotencyKey, plannedPaths, planFingerprint) {
  const paths = Array.isArray(plannedPaths)
    ? [...new Set(plannedPaths.map((path) => String(path).trim()).filter(Boolean))]
    : [];
  if (!paths.length || paths.length > 10000 || !/^[a-f0-9]{64}$/.test(String(planFingerprint || ""))) {
    throw creditError("INVALID_GENERATION_PLAN", "The generated file plan is not valid.", 400);
  }
  const maxFileRequests = Math.ceil(paths.length / 3) * MAX_FILE_ATTEMPTS;
  const initialAttempts = Object.fromEntries(paths.map((path) => [path, 0]));
  const [result] = await getDatabasePool().execute(
    `UPDATE credit_ledger
     SET metadata = JSON_SET(
       COALESCE(metadata, JSON_OBJECT()),
       '$.max_file_requests', ?,
       '$.file_requests_used', 0,
       '$.planned_paths', CAST(? AS JSON),
       '$.file_attempts', CAST(? AS JSON),
       '$.plan_fingerprint', ?,
       '$.plan_approved', CAST('false' AS JSON)
     )
     WHERE user_id = ? AND credit_type = 'message' AND entry_type = 'session'
       AND idempotency_key = ?`,
    [maxFileRequests, JSON.stringify(paths), JSON.stringify(initialAttempts), String(planFingerprint), String(userId), String(idempotencyKey)],
  );
  if (!result.affectedRows) {
    throw creditError("GENERATION_USAGE_SESSION_MISSING", "The generation usage session expired. Please create a new plan.", 409);
  }
  return { maxFileRequests, plannedFileCount: paths.length };
}


export async function approveGenerationPlan(userId, idempotencyKey, planFingerprint, now = new Date()) {
  const ownerId = String(userId);
  const key = String(idempotencyKey || "").trim();
  const fingerprint = String(planFingerprint || "");
  if (!key || key.length > 128 || !/^[a-f0-9]{64}$/.test(fingerprint)) {
    throw creditError("INVALID_GENERATION_APPROVAL", "A valid plan approval is required.", 400);
  }
  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT id, metadata, created_at FROM credit_ledger
       WHERE user_id = ? AND credit_type = 'message' AND entry_type = 'session'
         AND idempotency_key = ? LIMIT 1 FOR UPDATE`,
      [ownerId, key],
    );
    if (!rows.length) throw creditError("GENERATION_USAGE_SESSION_MISSING", "The generation usage session expired. Create a new plan.", 409);
    const metadata = parseJson(rows[0].metadata);
    const createdAt = rows[0].created_at instanceof Date ? rows[0].created_at : new Date(rows[0].created_at);
    const ageMs = now.getTime() - createdAt.getTime();
    if (
      metadata.operation !== "/plan" || metadata.finalized ||
      !Number.isFinite(ageMs) || ageMs < 0 || ageMs > GENERATION_SESSION_TTL_MS ||
      Number(metadata.max_file_requests || 0) < 1 ||
      metadata.plan_fingerprint !== fingerprint
    ) {
      throw creditError("GENERATION_PLAN_APPROVAL_MISMATCH", "This plan has changed or expired. Create a new plan before generating files.", 409);
    }
    if (!metadata.plan_approved) {
      await connection.execute(
        `UPDATE credit_ledger
         SET metadata = JSON_SET(COALESCE(metadata, JSON_OBJECT()), '$.plan_approved', CAST('true' AS JSON), '$.plan_approved_at', ?)
         WHERE id = ? AND user_id = ?`,
        [now.toISOString(), rows[0].id, ownerId],
      );
    }
    await connection.commit();
    return { approved: true };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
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
       WHERE user_id = ? AND credit_type = 'message' AND entry_type = 'session'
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
      metadata.operation !== "/plan" || metadata.finalized || metadata.plan_approved !== true ||
      !Number.isFinite(ageMs) ||
      ageMs < 0 ||
      ageMs > GENERATION_SESSION_TTL_MS ||
      maxRequests < 1 ||
      usedRequests >= maxRequests ||
      paths.some((path) => !plannedPaths.includes(path) || Number(attempts[path] || 0) >= MAX_FILE_ATTEMPTS)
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
