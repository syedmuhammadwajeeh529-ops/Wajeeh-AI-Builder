import { randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { getDatabasePool } from "../db.js";
import { sendAuthEmail } from "../auth/email.js";
import { createSession, hashToken, requireSessionUser, revokeCurrentSession } from "../auth/session.js";
import { requireBase44User } from "../middleware/requireBase44User.js";

const router = Router();
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;
const VERIFICATION_TTL_MINUTES = 10;
const RESET_TTL_MINUTES = 30;
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
const codeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false });

function normaliseEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && timingSafeEqual(a, b);
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    full_name: user.full_name || "",
    role: user.role || "user",
    defaults: user.preferences || {},
    email_verified: Boolean(user.email_verified_at),
  };
}

function authError(message, status, code) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

async function issueToken(userId, tokenType, rawToken, ttlMinutes) {
  const pool = getDatabasePool();
  const tokenHash = hashToken(rawToken);
  await pool.execute(
    "UPDATE auth_tokens SET consumed_at = CURRENT_TIMESTAMP(3) WHERE user_id = ? AND token_type = ? AND consumed_at IS NULL",
    [userId, tokenType],
  );
  await pool.execute(
    `INSERT INTO auth_tokens (id, user_id, token_type, token_hash, expires_at)
     VALUES (?, ?, ?, ?, DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL ? MINUTE))`,
    [randomUUID(), userId, tokenType, tokenHash, ttlMinutes],
  );
}

async function sendVerificationCode(user) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await issueToken(user.id, "verify_email", code, VERIFICATION_TTL_MINUTES);
  await sendAuthEmail({
    to: user.email,
    subject: "Verify your Wajeeh AI Builder account",
    text: `Your verification code is ${code}. It expires in ${VERIFICATION_TTL_MINUTES} minutes.`,
    html: `<p>Your Wajeeh AI Builder verification code is:</p><p style="font-size:28px;font-weight:700;letter-spacing:8px">${code}</p><p>This code expires in ${VERIFICATION_TTL_MINUTES} minutes.</p>`,
  });
}

async function findValidToken(token, tokenType) {
  const [rows] = await getDatabasePool().execute(
    `SELECT id, user_id, token_hash, attempts
     FROM auth_tokens
     WHERE token_hash = ? AND token_type = ? AND consumed_at IS NULL
       AND expires_at > CURRENT_TIMESTAMP(3) AND attempts < 5
     LIMIT 1`,
    [hashToken(token), tokenType],
  );
  return rows[0] || null;
}

router.post("/register", codeLimiter, async (request, response, next) => {
  try {
    const email = normaliseEmail(request.body?.email);
    const password = String(request.body?.password || "");
    if (!EMAIL_PATTERN.test(email) || email.length > 320) {
      return response.status(400).json({ error: "Enter a valid email address", code: "INVALID_EMAIL" });
    }
    if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
      return response.status(400).json({ error: `Password must be ${PASSWORD_MIN_LENGTH} to ${PASSWORD_MAX_LENGTH} characters`, code: "INVALID_PASSWORD" });
    }

    const pool = getDatabasePool();
    const [existingRows] = await pool.execute(
      "SELECT id, email, status FROM users WHERE email_normalized = ? LIMIT 1",
      [email],
    );
    if (existingRows[0]?.status === "active") {
      return response.status(409).json({ error: "An account with this email already exists", code: "ACCOUNT_EXISTS" });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    let user;
    if (existingRows[0]) {
      await pool.execute(
        "UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
        [passwordHash, existingRows[0].id],
      );
      user = { id: existingRows[0].id, email: existingRows[0].email };
    } else {
      const id = randomUUID();
      await pool.execute(
        "INSERT INTO users (id, email, email_normalized, password_hash, status) VALUES (?, ?, ?, ?, 'pending_verification')",
        [id, email, email, passwordHash],
      );
      user = { id, email };
    }

    await sendVerificationCode(user);
    return response.status(201).json({ success: true, requires_verification: true });
  } catch (error) {
    next(error);
  }
});

router.post("/verify-email", codeLimiter, async (request, response, next) => {
  try {
    const email = normaliseEmail(request.body?.email);
    const code = String(request.body?.otpCode || request.body?.code || "").trim();
    if (!EMAIL_PATTERN.test(email) || !/^\d{6}$/.test(code)) {
      return response.status(400).json({ error: "Enter the six-digit verification code", code: "INVALID_CODE" });
    }
    const [users] = await getDatabasePool().execute(
      "SELECT id, email, full_name, role, status, email_verified_at, preferences FROM users WHERE email_normalized = ? LIMIT 1",
      [email],
    );
    const user = users[0];
    if (!user) return response.status(400).json({ error: "Invalid or expired verification code", code: "INVALID_CODE" });
    if (user.status === "active" && user.email_verified_at) {
      return response.status(409).json({ error: "Email is already verified", code: "ALREADY_VERIFIED" });
    }

    const [tokenRows] = await getDatabasePool().execute(
      `SELECT id, token_hash, attempts FROM auth_tokens
       WHERE user_id = ? AND token_type = 'verify_email' AND consumed_at IS NULL
         AND expires_at > CURRENT_TIMESTAMP(3) AND attempts < 5
       ORDER BY created_at DESC LIMIT 1`,
      [user.id],
    );
    const token = tokenRows[0];
    if (!token || !safeEqual(token.token_hash, hashToken(code))) {
      if (token) await getDatabasePool().execute("UPDATE auth_tokens SET attempts = attempts + 1 WHERE id = ?", [token.id]);
      return response.status(400).json({ error: "Invalid or expired verification code", code: "INVALID_CODE" });
    }

    await getDatabasePool().execute(
      "UPDATE auth_tokens SET consumed_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
      [token.id],
    );
    await getDatabasePool().execute(
      "UPDATE users SET status = 'active', email_verified_at = CURRENT_TIMESTAMP(3), updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
      [user.id],
    );
    await createSession(request, response, user.id);
    return response.json({ success: true, user: publicUser({ ...user, status: "active", email_verified_at: new Date() }) });
  } catch (error) {
    next(error);
  }
});

router.post("/resend-verification", codeLimiter, async (request, response, next) => {
  try {
    const email = normaliseEmail(request.body?.email);
    const [users] = await getDatabasePool().execute(
      "SELECT id, email, status FROM users WHERE email_normalized = ? LIMIT 1",
      [email],
    );
    if (users[0]?.status === "pending_verification") await sendVerificationCode(users[0]);
    return response.json({ success: true });
  } catch (error) {
    next(error);
  }
});

router.post("/login", authLimiter, async (request, response, next) => {
  try {
    const email = normaliseEmail(request.body?.email);
    const password = String(request.body?.password || "");
    const [rows] = await getDatabasePool().execute(
      "SELECT id, email, full_name, role, status, email_verified_at, password_hash, preferences FROM users WHERE email_normalized = ? LIMIT 1",
      [email],
    );
    const user = rows[0];
    if (!user?.password_hash || !(await bcrypt.compare(password, user.password_hash))) {
      return response.status(401).json({ error: "Invalid email or password", code: "INVALID_CREDENTIALS" });
    }
    if (user.status === "pending_verification" || !user.email_verified_at) {
      return response.status(403).json({ error: "Verify your email before signing in", code: "EMAIL_NOT_VERIFIED" });
    }
    if (user.status !== "active") {
      return response.status(403).json({ error: "This account is disabled", code: "ACCOUNT_DISABLED" });
    }

    await getDatabasePool().execute("UPDATE users SET last_login_at = CURRENT_TIMESTAMP(3) WHERE id = ?", [user.id]);
    await createSession(request, response, user.id);
    return response.json({ success: true, user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

router.post("/logout", async (request, response, next) => {
  try {
    await revokeCurrentSession(request, response);
    return response.json({ success: true });
  } catch (error) {
    next(error);
  }
});

router.get("/me", requireSessionUser, (request, response) => {
  response.json({ user: request.user });
});

router.patch("/me", requireSessionUser, async (request, response, next) => {
  try {
    const fullName = request.body?.full_name === undefined
      ? request.user.full_name
      : String(request.body.full_name).trim().slice(0, 160);
    const preferences = request.body?.defaults && typeof request.body.defaults === "object"
      ? { ...request.user.preferences, ...request.body.defaults }
      : request.user.preferences;
    await getDatabasePool().execute(
      "UPDATE users SET full_name = ?, preferences = CAST(? AS JSON), updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
      [fullName, JSON.stringify(preferences || {}), request.user.id],
    );
    return response.json({ user: { ...request.user, full_name: fullName, preferences, defaults: preferences } });
  } catch (error) {
    next(error);
  }
});

router.post("/forgot-password", codeLimiter, async (request, response, next) => {
  try {
    const email = normaliseEmail(request.body?.email);
    const [users] = await getDatabasePool().execute(
      "SELECT id, email FROM users WHERE email_normalized = ? AND status = 'active' LIMIT 1",
      [email],
    );
    if (users[0]) {
      const token = randomBytes(32).toString("base64url");
      await issueToken(users[0].id, "reset_password", token, RESET_TTL_MINUTES);
      const appUrl = String(process.env.APP_URL || `${request.protocol}://${request.get("host")}`).replace(/\/$/, "");
      const link = `${appUrl}/reset-password?token=${encodeURIComponent(token)}`;
      await sendAuthEmail({
        to: users[0].email,
        subject: "Reset your Wajeeh AI Builder password",
        text: `Use this link to reset your password. It expires in ${RESET_TTL_MINUTES} minutes: ${link}`,
        html: `<p>Use the link below to reset your Wajeeh AI Builder password.</p><p><a href="${link}">Reset password</a></p><p>This link expires in ${RESET_TTL_MINUTES} minutes.</p>`,
      });
    }
    return response.json({ success: true });
  } catch (error) {
    next(error);
  }
});

router.post("/reset-password", codeLimiter, async (request, response, next) => {
  try {
    const tokenValue = String(request.body?.resetToken || request.body?.token || "");
    const password = String(request.body?.newPassword || request.body?.password || "");
    if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
      return response.status(400).json({ error: `Password must be ${PASSWORD_MIN_LENGTH} to ${PASSWORD_MAX_LENGTH} characters`, code: "INVALID_PASSWORD" });
    }
    const token = await findValidToken(tokenValue, "reset_password");
    if (!token || !safeEqual(token.token_hash, hashToken(tokenValue))) {
      return response.status(400).json({ error: "This password reset link is invalid or expired", code: "INVALID_RESET_TOKEN" });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    await getDatabasePool().execute(
      "UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
      [passwordHash, token.user_id],
    );
    await getDatabasePool().execute(
      "UPDATE auth_tokens SET consumed_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
      [token.id],
    );
    await getDatabasePool().execute(
      "UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP(3) WHERE user_id = ? AND revoked_at IS NULL",
      [token.user_id],
    );
    return response.json({ success: true });
  } catch (error) {
    next(error);
  }
});

router.post("/legacy-exchange", requireBase44User, async (request, response, next) => {
  const connection = await getDatabasePool().getConnection();
  try {
    const legacyId = String(request.user.id);
    const email = normaliseEmail(request.user.email);
    if (!legacyId || !EMAIL_PATTERN.test(email)) {
      return response.status(400).json({ error: "The legacy account does not contain a valid email address" });
    }

    await connection.beginTransaction();
    const [migrationRows] = await connection.execute(
      "SELECT migration_key FROM app_migrations WHERE user_id = ? AND migration_key = 'base44-records-v1' LIMIT 1",
      [legacyId],
    );
    if (!migrationRows.length) throw authError("Import the existing account data before completing the account migration", 409, "LEGACY_IMPORT_INCOMPLETE");
    const [legacyRows] = await connection.execute(
      "SELECT id, email, email_normalized, full_name, role, status FROM users WHERE legacy_base44_id = ? LIMIT 1",
      [legacyId],
    );
    const [emailRows] = legacyRows.length ? [legacyRows] : await connection.execute(
      "SELECT id, email, email_normalized, full_name, role, status FROM users WHERE email_normalized = ? LIMIT 1",
      [email],
    );

    let localUser = emailRows[0];
    if (localUser && localUser.status !== "active") {
      throw authError("Verify the email address on your local account before linking it", 403, "EMAIL_NOT_VERIFIED");
    }

    if (!localUser) {
      const name = String(request.user.full_name || request.user.name || "").slice(0, 160);
      const role = request.user.role === "admin" ? "admin" : "user";
      await connection.execute(
        `INSERT INTO users
          (id, legacy_base44_id, email, email_normalized, full_name, role, status, email_verified_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', CURRENT_TIMESTAMP(3))`,
        [legacyId, legacyId, request.user.email, email, name, role],
      );
      localUser = { id: legacyId, email: request.user.email, full_name: name, role, status: "active" };
    } else {
      await connection.execute(
        "UPDATE users SET legacy_base44_id = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
        [legacyId, localUser.id],
      );
      if (localUser.id !== legacyId) {
        await connection.execute(
          `INSERT IGNORE INTO app_records (id, entity, owner_id, project_id, data, created_at, updated_at)
           SELECT id, entity, ?, project_id, data, created_at, updated_at
           FROM app_records WHERE owner_id = ?`,
          [localUser.id, legacyId],
        );
        await connection.execute("DELETE FROM app_records WHERE owner_id = ?", [legacyId]);
        await connection.execute(
          `INSERT IGNORE INTO app_migrations (user_id, migration_key, completed_at)
           SELECT ?, migration_key, completed_at FROM app_migrations WHERE user_id = ?`,
          [localUser.id, legacyId],
        );
        await connection.execute("DELETE FROM app_migrations WHERE user_id = ?", [legacyId]);
      }
    }

    await connection.commit();
    await createSession(request, response, localUser.id);
    return response.json({
      success: true,
      user: publicUser({ ...localUser, email_verified_at: new Date(), preferences: {} }),
    });
  } catch (error) {
    await connection.rollback().catch(() => {});
    next(error);
  } finally {
    connection.release();
  }
});

export default router;
