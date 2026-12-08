import { randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import QRCode from "qrcode";
import { getDatabasePool } from "../db.js";
import { sendAuthEmail } from "../auth/email.js";
import { appendSetCookie, createSession, hashToken, requireSessionUser, revokeCurrentSession } from "../auth/session.js";
import { buildTotpUri, decryptTotpSecret, encryptTotpSecret, formatTotpSecret, generateTotpSecret, matchingTotpStep } from "../auth/totp.js";
import { requireBase44User } from "../middleware/requireBase44User.js";

const router = Router();
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;
const VERIFICATION_TTL_MINUTES = 10;
const RESET_TTL_MINUTES = 30;
const MFA_CHALLENGE_TTL_MINUTES = 5;
const TRUSTED_DEVICE_TTL_DAYS = 30;
const MFA_CHALLENGE_COOKIE = "wajeeh_mfa_challenge";
const TRUSTED_DEVICE_COOKIE = "wajeeh_trusted_device";
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
const codeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false });


function readCookie(request, name) {
  for (const part of String(request.headers.cookie || "").split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

function writeCookie(response, name, value, { path, maxAge }) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  appendSetCookie(
    response,
    `${name}=${encodeURIComponent(value)}; HttpOnly; Path=${path}; SameSite=Lax; Max-Age=${maxAge}${secure}`,
  );
}

function clearCookie(response, name, path) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  appendSetCookie(response, `${name}=; HttpOnly; Path=${path}; SameSite=Lax; Max-Age=0${secure}`);
}

async function issueMfaChallenge(response, userId) {
  const token = randomBytes(32).toString("base64url");
  await getDatabasePool().execute(
    "DELETE FROM auth_mfa_challenges WHERE expires_at <= CURRENT_TIMESTAMP(3) OR consumed_at IS NOT NULL",
  );
  await getDatabasePool().execute(
    "DELETE FROM auth_mfa_challenges WHERE user_id = ? AND consumed_at IS NULL",
    [userId],
  );
  await getDatabasePool().execute(
    `INSERT INTO auth_mfa_challenges (id, user_id, token_hash, expires_at)
     VALUES (?, ?, ?, DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL ? MINUTE))`,
    [randomUUID(), userId, hashToken(token), MFA_CHALLENGE_TTL_MINUTES],
  );
  writeCookie(response, MFA_CHALLENGE_COOKIE, token, {
    path: "/api/auth/mfa",
    maxAge: MFA_CHALLENGE_TTL_MINUTES * 60,
  });
}

async function findMfaChallenge(request) {
  const token = readCookie(request, MFA_CHALLENGE_COOKIE);
  if (!token) return null;
  const [rows] = await getDatabasePool().execute(
    `SELECT id, user_id, attempts FROM auth_mfa_challenges
     WHERE token_hash = ? AND consumed_at IS NULL
       AND expires_at > CURRENT_TIMESTAMP(3) AND attempts < 5
     LIMIT 1`,
    [hashToken(token)],
  );
  return rows[0] || null;
}

async function findTrustedDevice(request, response, userId) {
  const token = readCookie(request, TRUSTED_DEVICE_COOKIE);
  if (!token) return false;
  const [rows] = await getDatabasePool().execute(
    `SELECT id FROM auth_trusted_devices
     WHERE user_id = ? AND token_hash = ? AND expires_at > CURRENT_TIMESTAMP(3)
     LIMIT 1`,
    [userId, hashToken(token)],
  );
  if (!rows[0]) {
    clearCookie(response, TRUSTED_DEVICE_COOKIE, "/api/auth");
    return false;
  }
  await getDatabasePool().execute(
    "UPDATE auth_trusted_devices SET last_used_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
    [rows[0].id],
  );
  return true;
}

async function rememberTrustedDevice(request, response, userId) {
  const token = randomBytes(32).toString("base64url");
  await getDatabasePool().execute(
    `INSERT INTO auth_trusted_devices (id, user_id, token_hash, label, expires_at)
     VALUES (?, ?, ?, ?, DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL ? DAY))`,
    [
      randomUUID(),
      userId,
      hashToken(token),
      String(request.get("user-agent") || "Trusted browser").slice(0, 160),
      TRUSTED_DEVICE_TTL_DAYS,
    ],
  );
  writeCookie(response, TRUSTED_DEVICE_COOKIE, token, {
    path: "/api/auth",
    maxAge: TRUSTED_DEVICE_TTL_DAYS * 24 * 60 * 60,
  });
}

async function completeMfaSignIn(request, response, challenge) {
  const [factors] = await getDatabasePool().execute(
    "SELECT id, secret_ciphertext, last_used_step FROM auth_mfa_factors WHERE user_id = ? AND factor_type = 'totp' AND verified_at IS NOT NULL LIMIT 1",
    [challenge.user_id],
  );
  const factor = factors[0];
  if (!factor?.secret_ciphertext) {
    throw authError("Authenticator setup is unavailable for this account", 403, "MFA_FACTOR_UNAVAILABLE");
  }

  const code = String(request.body?.code || "").trim();
  let matchedStep = null;
  try {
    matchedStep = matchingTotpStep(decryptTotpSecret(factor.secret_ciphertext), code);
  } catch (error) {
    if (error.code === "MFA_ENCRYPTION_NOT_CONFIGURED") throw error;
  }
  const lastUsedStep = factor.last_used_step === null ? null : Number(factor.last_used_step);
  let valid = matchedStep !== null && (lastUsedStep === null || matchedStep > lastUsedStep);
  if (valid) {
    const [stepUpdate] = await getDatabasePool().execute(
      "UPDATE auth_mfa_factors SET last_used_step = ? WHERE id = ? AND (last_used_step IS NULL OR last_used_step < ?)",
      [matchedStep, factor.id, matchedStep],
    );
    valid = stepUpdate.affectedRows === 1;
  }
  if (!valid) {
    await getDatabasePool().execute(
      "UPDATE auth_mfa_challenges SET attempts = attempts + 1 WHERE id = ?",
      [challenge.id],
    );
    if (challenge.attempts >= 4) {
      await getDatabasePool().execute(
        "UPDATE auth_mfa_challenges SET consumed_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
        [challenge.id],
      );
      clearCookie(response, MFA_CHALLENGE_COOKIE, "/api/auth/mfa");
    }
    throw authError("The authenticator code is invalid, expired, or already used", 400, "INVALID_MFA_CODE");
  }

  const [consumed] = await getDatabasePool().execute(
    "UPDATE auth_mfa_challenges SET consumed_at = CURRENT_TIMESTAMP(3) WHERE id = ? AND consumed_at IS NULL AND attempts < 5",
    [challenge.id],
  );
  if (consumed.affectedRows !== 1) {
    clearCookie(response, MFA_CHALLENGE_COOKIE, "/api/auth/mfa");
    throw authError("The sign-in challenge has already been used. Please sign in again.", 401, "MFA_CHALLENGE_EXPIRED");
  }
  clearCookie(response, MFA_CHALLENGE_COOKIE, "/api/auth/mfa");
  const [users] = await getDatabasePool().execute(
    "SELECT id, email, full_name, role, status, email_verified_at, preferences FROM users WHERE id = ? LIMIT 1",
    [challenge.user_id],
  );
  const user = users[0];
  if (!user || user.status !== "active") throw authError("This account is unavailable", 403, "ACCOUNT_DISABLED");
  if (request.body?.remember_device === true) {
    await rememberTrustedDevice(request, response, challenge.user_id);
  }
  await getDatabasePool().execute(
    "UPDATE users SET last_login_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
    [challenge.user_id],
  );
  await createSession(request, response, user.id);
  return response.json({ success: true, user: publicUser(user) });
}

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
    if (!user) {
      return response.status(401).json({ error: "Invalid email or password", code: "ACCOUNT_NOT_FOUND" });
    }
    if (!user.password_hash) {
      return response.status(401).json({ error: "This account needs to be linked or have its password reset", code: "NO_LOCAL_PASSWORD" });
    }
    if (!(await bcrypt.compare(password, user.password_hash))) {
      return response.status(401).json({ error: "Invalid email or password", code: "INVALID_CREDENTIALS" });
    }
    if (user.status === "pending_verification" || !user.email_verified_at) {
      return response.status(403).json({ error: "Verify your email before signing in", code: "EMAIL_NOT_VERIFIED" });
    }
    if (user.status !== "active") {
      return response.status(403).json({ error: "This account is disabled", code: "ACCOUNT_DISABLED" });
    }

    const [factors] = await getDatabasePool().execute(
      "SELECT id FROM auth_mfa_factors WHERE user_id = ? AND factor_type = 'totp' AND verified_at IS NOT NULL LIMIT 1",
      [user.id],
    );
    if (factors.length && !(await findTrustedDevice(request, response, user.id))) {
      await issueMfaChallenge(response, user.id);
      return response.json({
        mfa_required: true,
        auth_method: "first_party",
        next_step: "verify",
        mfa_methods: ["totp"],
      });
    }

    clearCookie(response, MFA_CHALLENGE_COOKIE, "/api/auth/mfa");
    await getDatabasePool().execute("UPDATE users SET last_login_at = CURRENT_TIMESTAMP(3) WHERE id = ?", [user.id]);
    await createSession(request, response, user.id);
    return response.json({ success: true, user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});


router.get("/mfa/challenge", async (request, response, next) => {
  try {
    const challenge = await findMfaChallenge(request);
    if (!challenge) {
      clearCookie(response, MFA_CHALLENGE_COOKIE, "/api/auth/mfa");
      return response.status(401).json({ error: "The sign-in challenge expired. Please sign in again.", code: "MFA_CHALLENGE_EXPIRED" });
    }
    return response.json({
      mfa_required: true,
      auth_method: "first_party",
      next_step: "verify",
      mfa_methods: ["totp"],
    });
  } catch (error) {
    next(error);
  }
});

router.post("/mfa/verify", codeLimiter, async (request, response, next) => {
  try {
    const challenge = await findMfaChallenge(request);
    if (!challenge) {
      clearCookie(response, MFA_CHALLENGE_COOKIE, "/api/auth/mfa");
      return response.status(401).json({ error: "The sign-in challenge expired. Please sign in again.", code: "MFA_CHALLENGE_EXPIRED" });
    }
    return await completeMfaSignIn(request, response, challenge);
  } catch (error) {
    next(error);
  }
});

router.get("/mfa/status", requireSessionUser, async (request, response, next) => {
  try {
    const [rows] = await getDatabasePool().execute(
      "SELECT factor_type, phone_number FROM auth_mfa_factors WHERE user_id = ? AND verified_at IS NOT NULL ORDER BY factor_type",
      [request.user.id],
    );
    return response.json({
      methods: rows.map((row) => row.factor_type),
      phone_hint: rows.find((row) => row.factor_type === "sms")?.phone_number || null,
    });
  } catch (error) {
    next(error);
  }
});

router.post("/mfa/totp/setup", requireSessionUser, codeLimiter, async (request, response, next) => {
  try {
    const secret = generateTotpSecret();
    const encrypted = encryptTotpSecret(secret);
    const [existing] = await getDatabasePool().execute(
      "SELECT id, verified_at FROM auth_mfa_factors WHERE user_id = ? AND factor_type = 'totp' LIMIT 1",
      [request.user.id],
    );
    if (existing[0]?.verified_at) {
      return response.status(409).json({
        error: "Authenticator is already enabled. Verify its current code to disable it before setting up a replacement.",
        code: "MFA_ALREADY_ENABLED",
      });
    }
    if (existing[0]) {
      await getDatabasePool().execute(
        "UPDATE auth_mfa_factors SET pending_secret_ciphertext = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
        [encrypted, existing[0].id],
      );
    } else {
      await getDatabasePool().execute(
        "INSERT INTO auth_mfa_factors (id, user_id, factor_type, pending_secret_ciphertext) VALUES (?, ?, 'totp', ?)",
        [randomUUID(), request.user.id, encrypted],
      );
    }

    const uri = buildTotpUri({ secret, email: request.user.email });
    const qrCode = await QRCode.toDataURL(uri, { errorCorrectionLevel: "M", margin: 1, width: 256 });
    return response.json({ secret_formatted: formatTotpSecret(secret), qr_code: qrCode });
  } catch (error) {
    next(error);
  }
});

router.post("/mfa/totp/verify", requireSessionUser, codeLimiter, async (request, response, next) => {
  try {
    const [rows] = await getDatabasePool().execute(
      "SELECT id, pending_secret_ciphertext FROM auth_mfa_factors WHERE user_id = ? AND factor_type = 'totp' LIMIT 1",
      [request.user.id],
    );
    const factor = rows[0];
    if (!factor?.pending_secret_ciphertext) {
      return response.status(409).json({ error: "Start authenticator setup again before verifying a code.", code: "MFA_SETUP_NOT_PENDING" });
    }

    let matchedStep = null;
    try {
      matchedStep = matchingTotpStep(decryptTotpSecret(factor.pending_secret_ciphertext), request.body?.code);
    } catch (error) {
      if (error.code === "MFA_ENCRYPTION_NOT_CONFIGURED") throw error;
    }
    if (matchedStep === null) {
      return response.status(400).json({ error: "The authenticator code is invalid. Check your device clock and try again.", code: "INVALID_MFA_CODE" });
    }

    await getDatabasePool().execute(
      `UPDATE auth_mfa_factors
       SET secret_ciphertext = pending_secret_ciphertext,
           pending_secret_ciphertext = NULL,
           last_used_step = ?,
           verified_at = CURRENT_TIMESTAMP(3),
           updated_at = CURRENT_TIMESTAMP(3)
       WHERE id = ?`,
      [matchedStep, factor.id],
    );
    return response.json({ success: true, methods: ["totp"] });
  } catch (error) {
    next(error);
  }
});

router.post("/mfa/disable", requireSessionUser, codeLimiter, async (request, response, next) => {
  try {
    const method = String(request.body?.method || "");
    if (method !== "totp") {
      return response.status(400).json({ error: "Unsupported authenticator method", code: "UNSUPPORTED_MFA_METHOD" });
    }
    const [rows] = await getDatabasePool().execute(
      "SELECT id, secret_ciphertext, last_used_step FROM auth_mfa_factors WHERE user_id = ? AND factor_type = 'totp' AND verified_at IS NOT NULL LIMIT 1",
      [request.user.id],
    );
    const factor = rows[0];
    if (!factor?.secret_ciphertext) {
      return response.status(404).json({ error: "Authenticator app is not enabled", code: "MFA_METHOD_NOT_FOUND" });
    }
    let matchedStep = null;
    try {
      matchedStep = matchingTotpStep(decryptTotpSecret(factor.secret_ciphertext), request.body?.code);
    } catch (error) {
      if (error.code === "MFA_ENCRYPTION_NOT_CONFIGURED") throw error;
    }
    const lastUsedStep = factor.last_used_step === null ? null : Number(factor.last_used_step);
    if (matchedStep === null || (lastUsedStep !== null && matchedStep <= lastUsedStep)) {
      return response.status(400).json({ error: "The authenticator code is invalid or already used", code: "INVALID_MFA_CODE" });
    }
    await getDatabasePool().execute("DELETE FROM auth_mfa_factors WHERE id = ?", [factor.id]);
    await getDatabasePool().execute("DELETE FROM auth_trusted_devices WHERE user_id = ?", [request.user.id]);
    await getDatabasePool().execute("DELETE FROM auth_mfa_challenges WHERE user_id = ?", [request.user.id]);
    clearCookie(response, TRUSTED_DEVICE_COOKIE, "/api/auth");
    clearCookie(response, MFA_CHALLENGE_COOKIE, "/api/auth/mfa");
    return response.json({ success: true, methods: [] });
  } catch (error) {
    next(error);
  }
});

router.post("/mfa/trusted-devices/clear", requireSessionUser, codeLimiter, async (request, response, next) => {
  try {
    const [rows] = await getDatabasePool().execute(
      "SELECT id, secret_ciphertext, last_used_step FROM auth_mfa_factors WHERE user_id = ? AND factor_type = 'totp' AND verified_at IS NOT NULL LIMIT 1",
      [request.user.id],
    );
    if (!rows[0]?.secret_ciphertext) {
      return response.status(400).json({ error: "The authenticator code is invalid", code: "INVALID_MFA_CODE" });
    }
    let matchedStep = null;
    try {
      matchedStep = matchingTotpStep(decryptTotpSecret(rows[0].secret_ciphertext), request.body?.code);
    } catch (error) {
      if (error.code === "MFA_ENCRYPTION_NOT_CONFIGURED") throw error;
    }
    const lastUsedStep = rows[0].last_used_step === null ? null : Number(rows[0].last_used_step);
    if (matchedStep === null || (lastUsedStep !== null && matchedStep <= lastUsedStep)) {
      return response.status(400).json({ error: "The authenticator code is invalid or already used", code: "INVALID_MFA_CODE" });
    }
    await getDatabasePool().execute(
      "UPDATE auth_mfa_factors SET last_used_step = ? WHERE id = ? AND (last_used_step IS NULL OR last_used_step < ?)",
      [matchedStep, rows[0].id, matchedStep],
    );
    await getDatabasePool().execute("DELETE FROM auth_trusted_devices WHERE user_id = ?", [request.user.id]);
    clearCookie(response, TRUSTED_DEVICE_COOKIE, "/api/auth");
    return response.json({ success: true });
  } catch (error) {
    next(error);
  }
});

router.post("/logout", async (request, response, next) => {
  try {
    await revokeCurrentSession(request, response);
    clearCookie(response, MFA_CHALLENGE_COOKIE, "/api/auth/mfa");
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
    await getDatabasePool().execute("DELETE FROM auth_trusted_devices WHERE user_id = ?", [token.user_id]);
    await getDatabasePool().execute("DELETE FROM auth_mfa_challenges WHERE user_id = ?", [token.user_id]);
    clearCookie(response, TRUSTED_DEVICE_COOKIE, "/api/auth");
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


function safeReturnPath(raw) {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return "/";
  try {
    const url = new URL(raw, "https://local.invalid");
    if (url.origin !== "https://local.invalid") return "/";
    if (["/login", "/register", "/forgot-password", "/reset-password"].includes(url.pathname)) return "/";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/";
  }
}

function googleConfig(request) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw authError("Google sign-in is not configured on this server", 503, "GOOGLE_NOT_CONFIGURED");
  const appUrl = String(process.env.APP_URL || `${request.protocol}://${request.get("host")}`).replace(/\/$/, "");
  return {
    clientId,
    clientSecret,
    redirectUri: process.env.GOOGLE_REDIRECT_URI || `${appUrl}/api/auth/google/callback`,
  };
}

router.get("/google", async (request, response, next) => {
  try {
    const config = googleConfig(request);
    const state = randomBytes(32).toString("base64url");
    const returnTo = safeReturnPath(String(request.query.returnTo || "/"));
    await getDatabasePool().execute(
      "INSERT INTO auth_oauth_states (state_hash, return_to, expires_at) VALUES (?, ?, DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL 10 MINUTE))",
      [hashToken(state), returnTo],
    );
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state,
      prompt: "select_account",
    });
    response.redirect(302, url.toString());
  } catch (error) {
    if (error.code === "GOOGLE_NOT_CONFIGURED") {
      response.redirect(302, "/login?oauthError=google_not_configured");
      return;
    }
    next(error);
  }
});

router.get("/google/callback", async (request, response, next) => {
  try {
    const config = googleConfig(request);
    const state = String(request.query.state || "");
    const code = String(request.query.code || "");
    if (!state || !code) return response.redirect(302, "/login?oauthError=google_sign_in_failed");

    const [stateRows] = await getDatabasePool().execute(
      `SELECT state_hash, return_to FROM auth_oauth_states
       WHERE state_hash = ? AND consumed_at IS NULL AND expires_at > CURRENT_TIMESTAMP(3)
       LIMIT 1`,
      [hashToken(state)],
    );
    const savedState = stateRows[0];
    if (!savedState) return response.redirect(302, "/login?oauthError=invalid_oauth_state");
    await getDatabasePool().execute(
      "UPDATE auth_oauth_states SET consumed_at = CURRENT_TIMESTAMP(3) WHERE state_hash = ?",
      [savedState.state_hash],
    );

    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri,
        grant_type: "authorization_code",
      }),
    });
    const tokenPayload = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !tokenPayload.id_token) {
      return response.redirect(302, "/login?oauthError=google_sign_in_failed");
    }

    const verifyResponse = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(tokenPayload.id_token)}`,
    );
    const identity = await verifyResponse.json().catch(() => ({}));
    const issuerValid = ["accounts.google.com", "https://accounts.google.com"].includes(identity.iss);
    if (
      !verifyResponse.ok ||
      identity.aud !== config.clientId ||
      !issuerValid ||
      identity.email_verified !== "true" ||
      !identity.sub ||
      !EMAIL_PATTERN.test(normaliseEmail(identity.email))
    ) {
      return response.redirect(302, "/login?oauthError=google_identity_invalid");
    }

    const email = normaliseEmail(identity.email);
    const connection = await getDatabasePool().getConnection();
    let user;
    try {
      await connection.beginTransaction();
      const [accountRows] = await connection.execute(
        "SELECT user_id FROM auth_oauth_accounts WHERE provider = 'google' AND provider_user_id = ? LIMIT 1",
        [String(identity.sub)],
      );
      if (accountRows[0]) {
        const [users] = await connection.execute(
          "SELECT id, email, full_name, role, status FROM users WHERE id = ? LIMIT 1",
          [accountRows[0].user_id],
        );
        user = users[0];
      } else {
        const [emailRows] = await connection.execute(
          "SELECT id, email, full_name, role, status FROM users WHERE email_normalized = ? LIMIT 1",
          [email],
        );
        user = emailRows[0];
        if (!user) {
          const id = randomUUID();
          const fullName = String(identity.name || "").slice(0, 160);
          await connection.execute(
            `INSERT INTO users (id, email, email_normalized, full_name, status, email_verified_at)
             VALUES (?, ?, ?, ?, 'active', CURRENT_TIMESTAMP(3))`,
            [id, identity.email, email, fullName],
          );
          user = { id, email: identity.email, full_name: fullName, role: "user", status: "active" };
        } else if (user.status === "pending_verification") {
          await connection.execute(
            "UPDATE users SET status = 'active', email_verified_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
            [user.id],
          );
          user.status = "active";
        }
        if (user.status !== "active") throw authError("This account is disabled", 403, "ACCOUNT_DISABLED");
        await connection.execute(
          "INSERT INTO auth_oauth_accounts (id, user_id, provider, provider_user_id, provider_email) VALUES (?, ?, 'google', ?, ?)",
          [randomUUID(), user.id, String(identity.sub), identity.email],
        );
      }
      if (!user || user.status !== "active") throw authError("This account is unavailable", 403, "ACCOUNT_DISABLED");
      await connection.commit();
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally {
      connection.release();
    }

    const [mfaFactors] = await getDatabasePool().execute(
      "SELECT id FROM auth_mfa_factors WHERE user_id = ? AND factor_type = 'totp' AND verified_at IS NOT NULL LIMIT 1",
      [user.id],
    );
    if (mfaFactors.length && !(await findTrustedDevice(request, response, user.id))) {
      await issueMfaChallenge(response, user.id);
      const params = new URLSearchParams({
        mfa: "1",
        returnTo: safeReturnPath(savedState.return_to),
      });
      return response.redirect(302, `/login?${params.toString()}`);
    }

    clearCookie(response, MFA_CHALLENGE_COOKIE, "/api/auth/mfa");
    await getDatabasePool().execute("UPDATE users SET last_login_at = CURRENT_TIMESTAMP(3) WHERE id = ?", [user.id]);
    await createSession(request, response, user.id);
    return response.redirect(302, safeReturnPath(savedState.return_to));
  } catch (error) {
    if (error.code === "GOOGLE_NOT_CONFIGURED") {
      response.status(503).json({ error: error.message, code: error.code });
      return;
    }
    next(error);
  }
});

export default router;
