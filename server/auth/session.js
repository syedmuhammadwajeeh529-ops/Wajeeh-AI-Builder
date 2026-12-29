import { createHash, randomBytes, randomUUID } from "node:crypto";
import { getDatabasePool } from "../db.js";

export const SESSION_COOKIE = "wajeeh_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

export const hashToken = (token) => createHash("sha256").update(token).digest("hex");

export function readCookie(request, name) {
  const cookieHeader = request.headers.cookie || "";
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) {
      try {
        return decodeURIComponent(part.slice(separator + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function readSessionToken(request) {
  return readCookie(request, SESSION_COOKIE);
}

export function appendSetCookie(response, cookie) {
  const existing = response.getHeader("Set-Cookie");
  const cookies = existing ? (Array.isArray(existing) ? existing : [existing]) : [];
  response.setHeader("Set-Cookie", [...cookies, cookie]);
}

function setSessionCookie(response, token) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  appendSetCookie(
    response,
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secure}`,
  );
}

export function clearSessionCookie(response) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  appendSetCookie(response, `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure}`);
}

export async function createSession(request, response, userId) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
  await getDatabasePool().execute(
    `INSERT INTO auth_sessions
      (id, user_id, token_hash, expires_at, user_agent, ip_address)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      randomUUID(),
      String(userId),
      hashToken(token),
      expiresAt,
      String(request.get("user-agent") || "").slice(0, 512) || null,
      request.ip || null,
    ],
  );
  setSessionCookie(response, token);
}

export async function findSessionUser(request) {
  const token = readSessionToken(request);
  if (!token) return null;
  const [rows] = await getDatabasePool().execute(
    `SELECT u.id, u.email, u.full_name, u.role, u.status, u.preferences, s.id AS session_id
     FROM auth_sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?
       AND s.revoked_at IS NULL
       AND s.expires_at > CURRENT_TIMESTAMP(3)
       AND u.status = 'active'
     LIMIT 1`,
    [hashToken(token)],
  );
  const row = rows[0];
  if (!row) return null;
  await getDatabasePool().execute(
    "UPDATE auth_sessions SET last_used_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
    [row.session_id],
  );
  let preferences = {};
  if (row.preferences) {
    try {
      preferences = typeof row.preferences === "string" ? JSON.parse(row.preferences) : row.preferences;
    } catch {
      preferences = {};
    }
  }
  return {
    id: row.id,
    email: row.email,
    full_name: row.full_name || "",
    role: row.role,
    status: row.status,
    session_id: row.session_id,
    preferences,
    defaults: preferences,
  };
}

export async function revokeCurrentSession(request, response) {
  const token = readSessionToken(request);
  if (token) {
    await getDatabasePool().execute(
      "UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP(3) WHERE token_hash = ? AND revoked_at IS NULL",
      [hashToken(token)],
    );
  }
  clearSessionCookie(response);
}

export async function requireSessionUser(request, response, next) {
  try {
    const user = await findSessionUser(request);
    if (!user) {
      response.status(401).json({ error: "Unauthorized", code: "UNAUTHORIZED" });
      return;
    }
    request.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

/**
 * Atomically consume an unexpired, unconsumed authentication token.
 * MySQL's conditional UPDATE ensures concurrent requests cannot both win.
 */
export async function consumeAuthTokenOnce(connection, tokenId) {
  const [result] = await connection.execute(
    `UPDATE auth_tokens
     SET consumed_at = CURRENT_TIMESTAMP(3)
     WHERE id = ? AND consumed_at IS NULL
       AND expires_at > CURRENT_TIMESTAMP(3) AND attempts < 5`,
    [tokenId],
  );
  return result.affectedRows === 1;
}
