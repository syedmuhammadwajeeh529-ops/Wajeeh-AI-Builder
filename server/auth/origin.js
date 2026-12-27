const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function isAllowedRequestOrigin(request, configuredAppUrl = process.env.APP_URL) {
  const origin = request.get?.("origin") || request.headers?.origin;
  if (!origin) return true;

  try {
    const expectedUrl = configuredAppUrl || `${request.protocol}://${request.get("host")}`;
    return new URL(origin).origin === new URL(expectedUrl).origin;
  } catch {
    return false;
  }
}

export function requireSameOrigin(request, response, next) {
  if (SAFE_METHODS.has(String(request.method || "GET").toUpperCase()) ||
      isAllowedRequestOrigin(request)) {
    return next();
  }

  return response.status(403).json({
    error: "This request origin is not allowed.",
    code: "CSRF_ORIGIN_MISMATCH",
  });
}
