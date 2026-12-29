import { createHash, randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { getDatabasePool } from "../db.js";
import { clearSessionCookie } from "../auth/session.js";
import {
  createTotpProvisioningUri, decryptTotpSecret, encryptTotpSecret,
  findMatchingTotpStep, generateTotpSecret, mfaEncryptionAvailable, verifyTotpCode,
} from "../auth/totp.js";

const router = Router();
const mfaLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false });

function invalidCode(response) {
  return response.status(400).json({ error: "The authenticator code is invalid or expired", code: "INVALID_MFA_CODE" });
}
function encryptRecord(secret, userId) {
  const encrypted = encryptTotpSecret(secret, userId);
  return { ciphertext: encrypted.ciphertext.toString("base64"), nonce: encrypted.nonce,
    authTag: encrypted.authTag, keyVersion: encrypted.keyVersion };
}
function decryptRecord(row, userId) {
  return decryptTotpSecret({
    ciphertext: Buffer.from(row.secret_ciphertext, "base64"),
    nonce: row.secret_nonce, auth_tag: row.secret_auth_tag, key_version: row.key_version,
  }, userId);
}

router.get("/status", async (request, response, next) => {
  try {
    const ownerId = String(request.user.id);
    const [factors] = await getDatabasePool().execute(
      "SELECT factor_type, verified_at FROM auth_mfa_factors WHERE user_id = ?", [ownerId]);
    const [codes] = await getDatabasePool().execute(
      "SELECT COUNT(*) AS remaining FROM auth_mfa_recovery_codes WHERE user_id = ? AND used_at IS NULL", [ownerId]);
    const totp = factors.find((factor) => factor.factor_type === "totp");
    return response.json({ totpEnabled: Boolean(totp?.verified_at),
      recoveryCodesRemaining: Number(codes[0]?.remaining || 0), encryptionAvailable: mfaEncryptionAvailable() });
  } catch (error) { next(error); }
});

router.post("/setup", mfaLimiter, async (request, response, next) => {
  try {
    const ownerId = String(request.user.id);
    if (!mfaEncryptionAvailable()) {
      return response.status(503).json({ error: "TOTP setup is unavailable until the server encryption key is configured.", code: "MFA_ENCRYPTION_UNAVAILABLE" });
    }
    const [existing] = await getDatabasePool().execute(
      "SELECT verified_at FROM auth_mfa_factors WHERE user_id = ? AND factor_type = 'totp' LIMIT 1", [ownerId]);
    if (existing[0]?.verified_at) {
      return response.status(409).json({ error: "Authenticator-based MFA is already enabled.", code: "MFA_ALREADY_ENABLED" });
    }
    const secret = generateTotpSecret();
    const encrypted = encryptRecord(secret, ownerId);
    await getDatabasePool().execute(
      "INSERT INTO auth_mfa_factors " +
      "(id, user_id, factor_type, secret_ciphertext, secret_nonce, secret_auth_tag, key_version, verified_at) " +
      "VALUES (?, ?, 'totp', ?, ?, ?, ?, NULL) " +
      "ON DUPLICATE KEY UPDATE " +
      "secret_ciphertext = IF(verified_at IS NULL, VALUES(secret_ciphertext), secret_ciphertext), " +
      "secret_nonce = IF(verified_at IS NULL, VALUES(secret_nonce), secret_nonce), " +
      "secret_auth_tag = IF(verified_at IS NULL, VALUES(secret_auth_tag), secret_auth_tag), " +
      "key_version = IF(verified_at IS NULL, VALUES(key_version), key_version)",
      [randomUUID(), ownerId, encrypted.ciphertext, encrypted.nonce, encrypted.authTag, encrypted.keyVersion]);
    const [saved] = await getDatabasePool().execute(
      "SELECT verified_at FROM auth_mfa_factors WHERE user_id = ? AND factor_type = 'totp' LIMIT 1", [ownerId]);
    if (saved[0]?.verified_at) {
      return response.status(409).json({ error: "Authenticator-based MFA is already enabled.", code: "MFA_ALREADY_ENABLED" });
    }
    return response.json({ secret, provisioningUri: createTotpProvisioningUri(secret, request.user.email),
      issuer: "Wajeeh AI Builder", account: request.user.email });
  } catch (error) { next(error); }
});

router.post("/enable", mfaLimiter, async (request, response, next) => {
  const code = String(request.body?.code || "").trim();
  if (!/^\d{6}$/.test(code)) return invalidCode(response);
  const ownerId = String(request.user.id);
  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      "SELECT secret_ciphertext, secret_nonce, secret_auth_tag, key_version, verified_at " +
      "FROM auth_mfa_factors WHERE user_id = ? AND factor_type = 'totp' LIMIT 1 FOR UPDATE", [ownerId]);
    const factor = rows[0];
    if (!factor) {
      await connection.rollback();
      return response.status(409).json({ error: "Start authenticator setup before enabling MFA.", code: "MFA_SETUP_REQUIRED" });
    }
    if (factor.verified_at) {
      await connection.rollback();
      return response.status(409).json({ error: "Authenticator-based MFA is already enabled.", code: "MFA_ALREADY_ENABLED" });
    }
    const secret = decryptRecord(factor, ownerId);
    const matchedStep = findMatchingTotpStep(secret, code);
    if (matchedStep === null) {
      await connection.rollback();
      return invalidCode(response);
    }
    const recoveryCodes = Array.from({ length: 10 }, () => randomBytes(8).toString("hex").toUpperCase());
    await connection.execute(
      "UPDATE auth_mfa_factors SET verified_at = CURRENT_TIMESTAMP(3), last_used_step = ? " +
      "WHERE user_id = ? AND factor_type = 'totp'", [matchedStep, ownerId]);
    for (const recoveryCode of recoveryCodes) {
      await connection.execute(
        "INSERT INTO auth_mfa_recovery_codes (id, user_id, code_hash) VALUES (?, ?, ?)",
        [randomUUID(), ownerId, createHash("sha256").update(recoveryCode).digest("hex")]);
    }
    await connection.commit();
    return response.json({ success: true, recoveryCodes });
  } catch (error) {
    await connection.rollback().catch(() => {});
    next(error);
  } finally { connection.release(); }
});

router.post("/disable", mfaLimiter, async (request, response, next) => {
  try {
    const ownerId = String(request.user.id);
    const password = String(request.body?.password || "");
    const code = String(request.body?.code || "").trim();
    if (!password || !/^\d{6}$/.test(code)) return invalidCode(response);
    const [users] = await getDatabasePool().execute(
      "SELECT password_hash FROM users WHERE id = ? LIMIT 1", [ownerId]);
    if (!users[0]?.password_hash || !(await bcrypt.compare(password, users[0].password_hash))) {
      return response.status(401).json({ error: "Your password is incorrect.", code: "INVALID_CREDENTIALS" });
    }
    const connection = await getDatabasePool().getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute(
        "SELECT secret_ciphertext, secret_nonce, secret_auth_tag, key_version, verified_at " +
        "FROM auth_mfa_factors WHERE user_id = ? AND factor_type = 'totp' LIMIT 1 FOR UPDATE", [ownerId]);
      const factor = rows[0];
      if (!factor?.verified_at) {
        await connection.rollback();
        return response.status(409).json({ error: "Authenticator-based MFA is not enabled.", code: "MFA_NOT_ENABLED" });
      }
      if (!verifyTotpCode(decryptRecord(factor, ownerId), code)) {
        await connection.rollback();
        return invalidCode(response);
      }
      await connection.execute("DELETE FROM auth_mfa_recovery_codes WHERE user_id = ?", [ownerId]);
      await connection.execute("DELETE FROM auth_mfa_factors WHERE user_id = ? AND factor_type = 'totp'", [ownerId]);
      await connection.commit();
      return response.json({ success: true, totpEnabled: false });
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally { connection.release(); }
  } catch (error) { next(error); }
});


router.get("/sessions", async (request, response, next) => {
  try {
    const [rows] = await getDatabasePool().execute(
      "SELECT id, user_agent, ip_address, created_at, last_used_at, expires_at " +
      "FROM auth_sessions WHERE user_id = ? AND revoked_at IS NULL " +
      "AND expires_at > CURRENT_TIMESTAMP(3) ORDER BY last_used_at DESC, created_at DESC",
      [String(request.user.id)]
    );
    return response.json({
      sessions: rows.map((row) => ({
        id: row.id,
        userAgent: row.user_agent || "",
        ipAddress: row.ip_address || "",
        createdAt: row.created_at,
        lastUsedAt: row.last_used_at,
        expiresAt: row.expires_at,
        isCurrent: row.id === request.user.session_id,
      })),
    });
  } catch (error) { next(error); }
});

router.delete("/sessions/:sessionId", async (request, response, next) => {
  try {
    const sessionId = String(request.params.sessionId || "");
    if (!/^[0-9a-f-]{36}$/i.test(sessionId)) {
      return response.status(400).json({ error: "Invalid session identifier.", code: "INVALID_SESSION_ID" });
    }
    const [result] = await getDatabasePool().execute(
      "UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP(3) " +
      "WHERE id = ? AND user_id = ? AND revoked_at IS NULL",
      [sessionId, String(request.user.id)]
    );
    if (result.affectedRows !== 1) {
      return response.status(404).json({ error: "Session not found or already revoked.", code: "SESSION_NOT_FOUND" });
    }
    if (sessionId === request.user.session_id) clearSessionCookie(response);
    return response.json({ success: true, revokedCurrentSession: sessionId === request.user.session_id });
  } catch (error) { next(error); }
});

router.post("/sessions/revoke-others", async (request, response, next) => {
  try {
    if (!request.user.session_id) {
      return response.status(400).json({ error: "The current session could not be identified.", code: "CURRENT_SESSION_UNKNOWN" });
    }
    const [result] = await getDatabasePool().execute(
      "UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP(3) " +
      "WHERE user_id = ? AND id <> ? AND revoked_at IS NULL",
      [String(request.user.id), String(request.user.session_id)]
    );
    return response.json({ success: true, revokedCount: result.affectedRows });
  } catch (error) { next(error); }
});

export default router;
