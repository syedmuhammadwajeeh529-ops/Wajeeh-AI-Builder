import { randomUUID } from "node:crypto";
import { getDatabasePool } from "./db.js";

const utcDate = (date) => date.toISOString().slice(0, 10);

export function getUtcCreditPeriods(now = new Date()) {
  const today = utcDate(now);
  const monthStart = `${today.slice(0, 7)}-01`;
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const nextMonth = new Date(Date.UTC(year, month, 1));
  const nextDay = new Date(Date.UTC(year, month - 1, Number(today.slice(8, 10)) + 1));
  const monthEnd = utcDate(new Date(nextMonth.getTime() - 24 * 60 * 60 * 1000));
  return { today, monthStart, monthEnd, dayResetAt: nextDay.toISOString(), monthResetAt: nextMonth.toISOString() };
}

function creditError(message, code, details = {}) {
  const error = new Error(message);
  error.status = 429;
  error.code = code;
  error.details = details;
  return error;
}

async function getPlan(connection, userId) {
  // Serialise lazy subscription creation and all per-user credit operations.
  await connection.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", [userId]);
  const [subscriptions] = await connection.execute(
    `SELECT p.id, p.code, p.name, p.daily_message_limit, p.monthly_message_credits, p.monthly_integration_credits, p.monthly_zip_downloads, p.active_project_limit
     FROM user_subscriptions s
     INNER JOIN subscription_plans p ON p.id = s.plan_id
     WHERE s.user_id = ? AND s.status = 'active'
       AND s.starts_at <= CURRENT_TIMESTAMP(3)
       AND (s.ends_at IS NULL OR s.ends_at > CURRENT_TIMESTAMP(3))
     ORDER BY s.starts_at DESC LIMIT 1 FOR UPDATE`,
    [userId],
  );
  if (subscriptions[0]) return subscriptions[0];

  // New accounts may have been created after the plan migration. Assign Free
  // lazily, inside the same transaction, instead of leaving them unmetered.
  const [freePlans] = await connection.execute(
    "SELECT id, code, name, daily_message_limit, monthly_message_credits, monthly_integration_credits, monthly_zip_downloads, active_project_limit FROM subscription_plans WHERE code = 'free' AND is_active = TRUE LIMIT 1",
  );
  if (!freePlans[0]) {
    const error = new Error("The Free subscription plan is not configured.");
    error.status = 503;
    error.code = "SUBSCRIPTION_PLAN_MISSING";
    throw error;
  }
  await connection.execute(
    "INSERT INTO user_subscriptions (id, user_id, plan_id, status) VALUES (?, ?, ?, 'active')",
    [randomUUID(), userId, freePlans[0].id],
  );
  return freePlans[0];
}

async function ensureCreditPeriod(connection, userId, creditType, period, grantedCredits) {
  await connection.execute(
    `INSERT IGNORE INTO user_credit_periods
      (user_id, credit_type, period_start, period_end, granted_credits, used_credits)
     VALUES (?, ?, ?, ?, ?, 0)`,
    [userId, creditType, period.monthStart, period.monthEnd, grantedCredits],
  );
  const [rows] = await connection.execute(
    `SELECT period_start, period_end, granted_credits, used_credits
     FROM user_credit_periods
     WHERE user_id = ? AND credit_type = ? AND period_start = ?
     FOR UPDATE`,
    [userId, creditType, period.monthStart],
  );
  return rows[0];
}

async function ensureDailyUsage(connection, userId, today) {
  await connection.execute(
    "INSERT IGNORE INTO daily_message_usage (user_id, usage_date, messages_used) VALUES (?, ?, 0)",
    [userId, today],
  );
  const [rows] = await connection.execute(
    "SELECT messages_used FROM daily_message_usage WHERE user_id = ? AND usage_date = ? FOR UPDATE",
    [userId, today],
  );
  return Number(rows[0]?.messages_used ?? 0);
}

function snapshot(plan, monthly, dailyUsed, period) {
  const monthlyUsed = Number(monthly.used_credits);
  const monthlyGranted = Number(monthly.granted_credits);
  return {
    plan: plan.code,
    daily: {
      limit: Number(plan.daily_message_limit),
      used: dailyUsed,
      remaining: Math.max(0, Number(plan.daily_message_limit) - dailyUsed),
      resets_at: period.dayResetAt,
    },
    monthly: {
      limit: monthlyGranted,
      used: monthlyUsed,
      remaining: Math.max(0, monthlyGranted - monthlyUsed),
      resets_at: period.monthResetAt,
    },
  };
}

export async function getMessageCreditSummary(userId) {
  const pool = getDatabasePool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const plan = await getPlan(connection, String(userId));
    const period = getUtcCreditPeriods();
    const monthly = await ensureCreditPeriod(connection, String(userId), "message", period, Number(plan.monthly_message_credits));
    const integration = await ensureCreditPeriod(connection, String(userId), "integration", period, Number(plan.monthly_integration_credits));
    const dailyUsed = await ensureDailyUsage(connection, String(userId), period.today);
    const zip = await ensureZipPeriod(connection, String(userId), period, Number(plan.monthly_zip_downloads ?? 50));
    const [projectCounts] = await connection.execute(
      "SELECT COUNT(*) AS total FROM app_records WHERE entity = 'Project' AND owner_id = ?",
      [String(userId)],
    );
    const activeProjects = Number(projectCounts[0]?.total ?? 0);
    await connection.commit();
    return {
      ...snapshot(plan, monthly, dailyUsed, period),
      projects: {
        limit: Number(plan.active_project_limit ?? 25),
        active: activeProjects,
        remaining: Math.max(0, Number(plan.active_project_limit ?? 25) - activeProjects),
      },
      integration: {
        limit: Number(integration.granted_credits),
        used: Number(integration.used_credits),
        remaining: Math.max(0, Number(integration.granted_credits) - Number(integration.used_credits)),
        resets_at: period.monthResetAt,
      },
      zip_downloads: {
        limit: Number(zip.granted_downloads),
        used: Number(zip.used_downloads),
        remaining: Math.max(0, Number(zip.granted_downloads) - Number(zip.used_downloads)),
        resets_at: period.monthResetAt,
      },
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function consumeMessageCredit(userId, idempotencyKey = randomUUID()) {
  const ownerId = String(userId);
  const key = String(idempotencyKey).slice(0, 128);
  if (!key) throw new Error("A credit idempotency key is required.");
  const pool = getDatabasePool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const plan = await getPlan(connection, ownerId);
    const [existing] = await connection.execute(
      "SELECT id FROM credit_ledger WHERE user_id = ? AND idempotency_key = ? AND entry_type = 'consume' LIMIT 1",
      [ownerId, key],
    );
    const period = getUtcCreditPeriods();
    const monthly = await ensureCreditPeriod(connection, ownerId, "message", period, Number(plan.monthly_message_credits));
    const dailyUsed = await ensureDailyUsage(connection, ownerId, period.today);
    if (existing.length) {
      await connection.commit();
      return { ...snapshot(plan, monthly, dailyUsed, period), already_consumed: true };
    }

    if (dailyUsed >= Number(plan.daily_message_limit)) {
      throw creditError("Your daily message limit has been reached. You can send more messages after the daily reset.", "DAILY_MESSAGE_LIMIT_REACHED", snapshot(plan, monthly, dailyUsed, period));
    }
    if (Number(monthly.used_credits) >= Number(monthly.granted_credits)) {
      throw creditError("Your monthly message credits have been used. Your balance resets at the start of the next billing month.", "MONTHLY_MESSAGE_CREDITS_EXHAUSTED", snapshot(plan, monthly, dailyUsed, period));
    }

    await connection.execute(
      "UPDATE user_credit_periods SET used_credits = used_credits + 1 WHERE user_id = ? AND credit_type = 'message' AND period_start = ?",
      [ownerId, period.monthStart],
    );
    await connection.execute(
      "UPDATE daily_message_usage SET messages_used = messages_used + 1 WHERE user_id = ? AND usage_date = ?",
      [ownerId, period.today],
    );
    const balanceAfter = Number(monthly.granted_credits) - Number(monthly.used_credits) - 1;
    await connection.execute(
      `INSERT INTO credit_ledger
        (id, user_id, credit_type, period_start, entry_type, amount, balance_after, idempotency_key, reference_type, reference_id, metadata)
       VALUES (?, ?, 'message', ?, 'consume', -1, ?, ?, 'ai_message', ?, CAST(? AS JSON))`,
      [randomUUID(), ownerId, period.monthStart, balanceAfter, key, key, JSON.stringify({ usage_date: period.today })],
    );
    await connection.commit();
    return {
      ...snapshot(plan, { ...monthly, used_credits: Number(monthly.used_credits) + 1 }, dailyUsed + 1, period),
      already_consumed: false,
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function ensureZipPeriod(connection, userId, period, grantedDownloads) {
  await connection.execute(
    `INSERT IGNORE INTO user_zip_download_periods
      (user_id, period_start, period_end, granted_downloads, used_downloads)
     VALUES (?, ?, ?, ?, 0)`,
    [userId, period.monthStart, period.monthEnd, grantedDownloads],
  );
  const [rows] = await connection.execute(
    `SELECT granted_downloads, used_downloads
     FROM user_zip_download_periods
     WHERE user_id = ? AND period_start = ? FOR UPDATE`,
    [userId, period.monthStart],
  );
  return rows[0];
}

export async function consumeZipDownload(userId, idempotencyKey = randomUUID()) {
  const ownerId = String(userId);
  const key = String(idempotencyKey).slice(0, 128);
  if (!key) throw new Error("A ZIP download idempotency key is required.");
  const pool = getDatabasePool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const plan = await getPlan(connection, ownerId);
    const period = getUtcCreditPeriods();
    const zipLimit = Number(plan.monthly_zip_downloads ?? 50);
    const usage = await ensureZipPeriod(connection, ownerId, period, zipLimit);
    const [existing] = await connection.execute(
      "SELECT id FROM zip_download_ledger WHERE user_id = ? AND idempotency_key = ? LIMIT 1",
      [ownerId, key],
    );
    if (existing.length) {
      await connection.commit();
      return {
        limit: Number(usage.granted_downloads),
        used: Number(usage.used_downloads),
        remaining: Math.max(0, Number(usage.granted_downloads) - Number(usage.used_downloads)),
        resets_at: period.monthResetAt,
        already_consumed: true,
      };
    }
    if (Number(usage.used_downloads) >= Number(usage.granted_downloads)) {
      const error = creditError(
        "Your monthly ZIP download allowance has been used. It resets at the start of the next month.",
        "MONTHLY_ZIP_DOWNLOAD_LIMIT_REACHED",
        {
          limit: Number(usage.granted_downloads),
          used: Number(usage.used_downloads),
          remaining: 0,
          resets_at: period.monthResetAt,
        },
      );
      throw error;
    }
    await connection.execute(
      "UPDATE user_zip_download_periods SET used_downloads = used_downloads + 1 WHERE user_id = ? AND period_start = ?",
      [ownerId, period.monthStart],
    );
    await connection.execute(
      "INSERT INTO zip_download_ledger (id, user_id, period_start, idempotency_key) VALUES (?, ?, ?, ?)",
      [randomUUID(), ownerId, period.monthStart, key],
    );
    await connection.commit();
    return {
      limit: Number(usage.granted_downloads),
      used: Number(usage.used_downloads) + 1,
      remaining: Math.max(0, Number(usage.granted_downloads) - Number(usage.used_downloads) - 1),
      resets_at: period.monthResetAt,
      already_consumed: false,
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function consumeIntegrationCredits(userId, amount, idempotencyKey = randomUUID(), reference = {}) {
  const ownerId = String(userId);
  const credits = Number(amount);
  const rawKey = String(idempotencyKey).slice(0, 110);
  const key = `integration:${rawKey}`;
  if (!Number.isSafeInteger(credits) || credits < 1) throw new Error("Integration credit amount must be a positive integer.");
  if (!rawKey) throw new Error("An integration credit idempotency key is required.");
  const pool = getDatabasePool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const plan = await getPlan(connection, ownerId);
    const period = getUtcCreditPeriods();
    const monthly = await ensureCreditPeriod(connection, ownerId, "integration", period, Number(plan.monthly_integration_credits));
    const [existing] = await connection.execute(
      "SELECT id FROM credit_ledger WHERE user_id = ? AND idempotency_key = ? AND entry_type = 'consume' LIMIT 1",
      [ownerId, key],
    );
    if (existing.length) {
      await connection.commit();
      return {
        limit: Number(monthly.granted_credits),
        used: Number(monthly.used_credits),
        remaining: Math.max(0, Number(monthly.granted_credits) - Number(monthly.used_credits)),
        already_consumed: true,
      };
    }
    if (Number(monthly.used_credits) + credits > Number(monthly.granted_credits)) {
      const remaining = Math.max(0, Number(monthly.granted_credits) - Number(monthly.used_credits));
      throw creditError(
        "There are not enough monthly integration credits for this action.",
        "MONTHLY_INTEGRATION_CREDITS_EXHAUSTED",
        { limit: Number(monthly.granted_credits), used: Number(monthly.used_credits), remaining, requested: credits },
      );
    }
    const balanceAfter = Number(monthly.granted_credits) - Number(monthly.used_credits) - credits;
    await connection.execute(
      "UPDATE user_credit_periods SET used_credits = used_credits + ? WHERE user_id = ? AND credit_type = 'integration' AND period_start = ?",
      [credits, ownerId, period.monthStart],
    );
    await connection.execute(
      `INSERT INTO credit_ledger
        (id, user_id, credit_type, period_start, entry_type, amount, balance_after, idempotency_key, reference_type, reference_id, metadata)
       VALUES (?, ?, 'integration', ?, 'consume', ?, ?, ?, ?, ?, CAST(? AS JSON))`,
      [
        randomUUID(), ownerId, period.monthStart, -credits, balanceAfter, key,
        String(reference.type || "integration").slice(0, 64),
        String(reference.id || key).slice(0, 128),
        JSON.stringify({ requested_credits: credits }),
      ],
    );
    await connection.commit();
    return { limit: Number(monthly.granted_credits), used: Number(monthly.used_credits) + credits, remaining: balanceAfter, already_consumed: false };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function refundIntegrationCredits(userId, idempotencyKey) {
  const ownerId = String(userId);
  const key = `integration:${String(idempotencyKey).slice(0, 110)}`;
  const refundKey = `integration-refund:${String(idempotencyKey).slice(0, 100)}`;
  const pool = getDatabasePool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [refunds] = await connection.execute(
      "SELECT id FROM credit_ledger WHERE user_id = ? AND idempotency_key = ? LIMIT 1",
      [ownerId, refundKey],
    );
    if (refunds.length) {
      await connection.commit();
      return { refunded: false, already_refunded: true };
    }
    const [charges] = await connection.execute(
      "SELECT period_start, amount FROM credit_ledger WHERE user_id = ? AND idempotency_key = ? AND credit_type = 'integration' AND entry_type = 'consume' LIMIT 1 FOR UPDATE",
      [ownerId, key],
    );
    if (!charges.length) {
      await connection.commit();
      return { refunded: false, reason: "charge_not_found" };
    }
    const periodStart = charges[0].period_start;
    const amount = Math.abs(Number(charges[0].amount));
    await connection.execute(
      "UPDATE user_credit_periods SET used_credits = GREATEST(used_credits - ?, 0) WHERE user_id = ? AND credit_type = 'integration' AND period_start = ?",
      [amount, ownerId, periodStart],
    );
    const [periods] = await connection.execute(
      "SELECT granted_credits, used_credits FROM user_credit_periods WHERE user_id = ? AND credit_type = 'integration' AND period_start = ?",
      [ownerId, periodStart],
    );
    const balanceAfter = Number(periods[0]?.granted_credits ?? 0) - Number(periods[0]?.used_credits ?? 0);
    await connection.execute(
      `INSERT INTO credit_ledger
        (id, user_id, credit_type, period_start, entry_type, amount, balance_after, idempotency_key, reference_type, reference_id)
       VALUES (?, ?, 'integration', ?, 'refund', ?, ?, ?, 'integration', ?)`,
      [randomUUID(), ownerId, periodStart, amount, balanceAfter, refundKey, key],
    );
    await connection.commit();
    return { refunded: true, amount };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function refundMessageCredit(userId, idempotencyKey) {
  const ownerId = String(userId);
  const key = String(idempotencyKey).slice(0, 128);
  const refundKey = `refund:${key}`.slice(0, 128);
  const pool = getDatabasePool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [refunds] = await connection.execute(
      "SELECT id FROM credit_ledger WHERE user_id = ? AND idempotency_key = ? LIMIT 1",
      [ownerId, refundKey],
    );
    if (refunds.length) {
      await connection.commit();
      return { refunded: false, already_refunded: true };
    }
    const [charges] = await connection.execute(
      "SELECT period_start, metadata FROM credit_ledger WHERE user_id = ? AND idempotency_key = ? AND entry_type = 'consume' LIMIT 1 FOR UPDATE",
      [ownerId, key],
    );
    if (!charges.length) {
      await connection.commit();
      return { refunded: false, reason: "charge_not_found" };
    }
    const metadata = typeof charges[0].metadata === "string" ? JSON.parse(charges[0].metadata) : charges[0].metadata;
    const usageDate = metadata?.usage_date;
    const periodStart = charges[0].period_start;
    await connection.execute(
      "UPDATE user_credit_periods SET used_credits = GREATEST(used_credits - 1, 0) WHERE user_id = ? AND credit_type = 'message' AND period_start = ?",
      [ownerId, periodStart],
    );
    if (usageDate) {
      await connection.execute(
        "UPDATE daily_message_usage SET messages_used = GREATEST(messages_used - 1, 0) WHERE user_id = ? AND usage_date = ?",
        [ownerId, usageDate],
      );
    }
    const [periods] = await connection.execute(
      "SELECT granted_credits, used_credits FROM user_credit_periods WHERE user_id = ? AND credit_type = 'message' AND period_start = ?",
      [ownerId, periodStart],
    );
    const balanceAfter = Number(periods[0]?.granted_credits ?? 0) - Number(periods[0]?.used_credits ?? 0);
    await connection.execute(
      `INSERT INTO credit_ledger
        (id, user_id, credit_type, period_start, entry_type, amount, balance_after, idempotency_key, reference_type, reference_id)
       VALUES (?, ?, 'message', ?, 'refund', 1, ?, ?, 'ai_message', ?)`,
      [randomUUID(), ownerId, periodStart, balanceAfter, refundKey, key],
    );
    await connection.commit();
    return { refunded: true };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
