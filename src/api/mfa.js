async function request(path, { method = "GET", body } = {}) {
  const response = await fetch(path, {
    method,
    credentials: "include",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || "The security request failed");
    error.status = response.status;
    error.code = payload.code;
    throw error;
  }
  return payload;
}

const post = (path, body) => request(path, { method: "POST", body });

export const mfaClient = {
  status: () => request("/api/mfa/status"),
  setup: () => post("/api/mfa/setup", {}),
  enable: (code) => post("/api/mfa/enable", { code }),
  disable: ({ password, code }) => post("/api/mfa/disable", { password, code }),
  sessions: async () => (await request("/api/mfa/sessions")).sessions,
  revokeSession: (sessionId) => request("/api/mfa/sessions/" + encodeURIComponent(sessionId), { method: "DELETE" }),
  revokeOthers: () => post("/api/mfa/sessions/revoke-others", {}),
};
