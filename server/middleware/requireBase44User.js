import { createClientFromRequest } from "@base44/sdk";

function toWebRequest(request) {
  const protocol = request.protocol || "http";
  const host = request.get("host") || "localhost";
  const headers = new Headers();

  for (const [key, value] of Object.entries(request.headers)) {
    if (value === undefined) continue;
    headers.set(key, Array.isArray(value) ? value.join(", ") : String(value));
  }

  return new Request(`${protocol}://${host}${request.originalUrl}`, {
    method: "GET",
    headers,
  });
}

/**
 * Temporary bridge: validate the existing Base44 bearer token while application
 * records move into MySQL. This middleware will be replaced with first-party
 * session authentication in a later migration.
 */
export async function requireBase44User(request, response, next) {
  try {
    const client = createClientFromRequest(toWebRequest(request));
    const user = await client.auth.me();
    if (!user?.id) {
      response.status(401).json({ error: "Unauthorized" });
      return;
    }
    request.user = user;
    next();
  } catch (error) {
    if (error?.status === 401 || error?.status === 403) {
      response.status(401).json({ error: "Unauthorized" });
      return;
    }
    next(error);
  }
}
