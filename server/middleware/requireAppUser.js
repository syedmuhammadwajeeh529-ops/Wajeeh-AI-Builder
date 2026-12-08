import { createClientFromRequest } from "@base44/sdk";
import { findSessionUser, readSessionToken } from "../auth/session.js";

function toWebRequest(request) {
  const protocol = request.protocol || "http";
  const host = request.get("host") || "localhost";
  const headers = new Headers();

  for (const [key, value] of Object.entries(request.headers)) {
    if (value === undefined) continue;
    headers.set(key, Array.isArray(value) ? value.join(", ") : String(value));
  }

  return new Request(`${protocol}://${host}${request.originalUrl}`, { method: "GET", headers });
}

/**
 * During migration, accept either a first-party MySQL session cookie or a
 * legacy Base44 bearer token. New app sessions always take precedence.
 */
export async function requireAppUser(request, response, next) {
  try {
    if (readSessionToken(request)) {
      const user = await findSessionUser(request);
      if (user) {
        request.user = user;
        next();
        return;
      }
    }

    if (request.headers.authorization?.startsWith("Bearer ")) {
      const client = createClientFromRequest(toWebRequest(request));
      const user = await client.auth.me();
      if (user?.id) {
        request.user = user;
        request.legacyAuth = true;
        next();
        return;
      }
    }

    response.status(401).json({ error: "Unauthorized", code: "UNAUTHORIZED" });
  } catch (error) {
    if (error?.status === 401 || error?.status === 403) {
      response.status(401).json({ error: "Unauthorized", code: "UNAUTHORIZED" });
      return;
    }
    next(error);
  }
}
