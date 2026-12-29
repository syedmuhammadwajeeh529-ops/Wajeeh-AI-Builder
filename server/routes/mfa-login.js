import { createHash } from "node:crypto";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { getDatabasePool } from "../db.js";
import { decryptTotpSecret, findMatchingTotpStep } from "../auth/totp.js";
import { clearMfaChallengeCookie, MFA_CHALLENGE_COOKIE } from "../auth/mfa-challenge.js";
import { createSession, hashToken, readCookie } from "../auth/session.js";

const router = Router();
const challengeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });

function invalidChallenge(response) {
  clearMfaChallengeCookie(response);
  return response.status(400).json({ error: "This sign-in challenge is invalid or expired. Please sign in again.", code: "INVALID_MFA_CHALLENGE" });
}

router.post("/verify", challengeLimiter, async (request, response, next) => {
  const token = String(request.body?.challengeToken || readCookie(request, MFA_CHALLENGE_COOKIE) || "");
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return invalidChallenge(response);
  const code = String(request.body?.code || "").trim();
  const recoveryCode = String(request.body?.recoveryCode || "").replace(/[\s-]/g, "").toUpperCase();
  if (!/^\d{6}$/.test(code) && !/^[A-F0-9]{16}$/.test(recoveryCode)) {
    return response.status(400).json({ error: "Enter an authenticator code or an unused recovery code.", code: "INVALID_MFA_CODE" });
  }

  const connection = await getDatabasePool().getConnection();
  let userId;
  try {
    await connection.beginTransaction();
    const [challenges] = await connection.execute(
      "SELECT id, user_id, attempts FROM auth_mfa_login_challenges " +
      "WHERE challenge_hash = ? AND consumed_at IS NULL AND expires_at > CURRENT_TIMESTAMP(3) AND attempts < 5 " +
      "LIMIT 1 FOR UPDATE",
      [hashToken(token)]
    );
    const challenge = challenges[0];
    if (!challenge) {
      await connection.rollback();
      return invalidChallenge(response);
    }
    userId = String(challenge.user_id);
    const [users] = await connection.execute(
      "SELECT id, status FROM users WHERE id = ? LIMIT 1 FOR UPDATE", [userId]);
    const user = users[0];
    const [factors] = await connection.execute(
      "SELECT secret_ciphertext, secret_nonce, secret_auth_tag, key_version, last_used_step, verified_at " +
      "FROM auth_mfa_factors WHERE user_id = ? AND factor_type = 'totp' LIMIT 1 FOR UPDATE",
      [userId]
    );
    const factor = factors[0];
    let valid = false;
    if (user?.status === "active" && factor?.verified_at) {
      if (/^\d{6}$/.test(code)) {
        const secret = decryptTotpSecret({
          ciphertext: Buffer.from(factor.secret_ciphertext, "base64"),
          nonce: factor.secret_nonce,
          auth_tag: factor.secret_auth_tag,
          key_version: factor.key_version,
        }, userId);
        const step = findMatchingTotpStep(secret, code);
        const lastUsed = factor.last_used_step === null ? -1 : Number(factor.last_used_step);
        if (step !== null && step > lastUsed) {
          await connection.execute(
            "UPDATE auth_mfa_factors SET last_used_step = ? WHERE user_id = ? AND factor_type = 'totp'",
            [step, userId]
          );
          valid = true;
        }
      } else {
        const codeHash = createHash("sha256").update(recoveryCode).digest("hex");
        const [recoveryRows] = await connection.execute(
          "SELECT id FROM auth_mfa_recovery_codes WHERE user_id = ? AND code_hash = ? AND used_at IS NULL LIMIT 1 FOR UPDATE",
          [userId, codeHash]
        );
        if (recoveryRows[0]) {
          await connection.execute(
            "UPDATE auth_mfa_recovery_codes SET used_at = CURRENT_TIMESTAMP(3) WHERE id = ? AND used_at IS NULL",
            [recoveryRows[0].id]
          );
          valid = true;
        }
      }
    }
    if (!valid) {
      await connection.execute(
        "UPDATE auth_mfa_login_challenges SET attempts = attempts + 1, " +
        "consumed_at = IF(attempts + 1 >= 5, CURRENT_TIMESTAMP(3), consumed_at) WHERE id = ?",
        [challenge.id]
      );
      await connection.commit();
      return response.status(400).json({ error: "The authenticator or recovery code is invalid.", code: "INVALID_MFA_CODE" });
    }
    await connection.execute(
      "UPDATE auth_mfa_login_challenges SET consumed_at = CURRENT_TIMESTAMP(3) WHERE id = ? AND consumed_at IS NULL",
      [challenge.id]
    );
    await connection.execute("UPDATE users SET last_login_at = CURRENT_TIMESTAMP(3) WHERE id = ?", [userId]);
    await connection.commit();
  } catch (error) {
    await connection.rollback().catch(() => {});
    next(error);
    return;
  } finally {
    connection.release();
  }
  try {
    await createSession(request, response, userId);
    clearMfaChallengeCookie(response);
    return response.json({ success: true });
  } catch (error) {
    next(error);
  }
});

export default router;
