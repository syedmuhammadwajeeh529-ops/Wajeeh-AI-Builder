import { randomBytes, randomUUID } from "node:crypto";
import { getDatabasePool } from "../db.js";
import { hashToken } from "./session.js";

export const MFA_CHALLENGE_COOKIE = "wajeeh_mfa_challenge";

export async function createMfaLoginChallenge(userId) {
  const token = randomBytes(32).toString("base64url");
  await getDatabasePool().execute(
    "INSERT INTO auth_mfa_login_challenges (id, user_id, challenge_hash, expires_at) " +
    "VALUES (?, ?, ?, DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL 5 MINUTE))",
    [randomUUID(), String(userId), hashToken(token)]
  );
  return token;
}

export function setMfaChallengeCookie(response, token) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  response.setHeader("Set-Cookie", [
    ...(Array.isArray(response.getHeader("Set-Cookie")) ? response.getHeader("Set-Cookie") : response.getHeader("Set-Cookie") ? [response.getHeader("Set-Cookie")] : []),
    MFA_CHALLENGE_COOKIE + "=" + encodeURIComponent(token) + "; HttpOnly; Path=/api/auth/mfa/verify; SameSite=Lax; Max-Age=300" + secure,
  ]);
}

export function clearMfaChallengeCookie(response) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const existing = response.getHeader("Set-Cookie");
  const cookies = existing ? (Array.isArray(existing) ? existing : [existing]) : [];
  response.setHeader("Set-Cookie", [
    ...cookies,
    MFA_CHALLENGE_COOKIE + "=; HttpOnly; Path=/api/auth/mfa/verify; SameSite=Lax; Max-Age=0" + secure,
  ]);
}
