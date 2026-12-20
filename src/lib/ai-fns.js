async function request(path, data) {
  const idempotencyKey = data?.idempotencyKey || globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const payload = { ...(data ?? {}) };
  delete payload.idempotencyKey;
  const response = await fetch(path, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(payload),
  });
  const result = await response.json().catch(() => ({}));
  if (typeof window !== "undefined") window.dispatchEvent(new Event("wajeeh:credits-updated"));
  if (!response.ok) {
    const error = new Error(result.error || "The AI request failed");
    error.status = response.status;
    error.code = result.code;
    error.details = result.details;
    throw error;
  }
  return result;
}

// These client functions preserve the interface used by the existing React
// screens while all provider calls and credentials stay inside the Express API.
export const planProject = ({ data }) => request("/api/ai/plan", data);
export const generateFileBatch = ({ data }) => request("/api/ai/files", data);
export const modifyProjectFiles = ({ data }) => request("/api/ai/modify", data);
export const testProvider = ({ data }) => request("/api/ai/test-provider", data);
export const completeText = ({ data }) => request("/api/ai/complete-text", data);

async function creditRequest(path, idempotencyKey) {
  const response = await fetch(path, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: "{}",
  });
  const result = await response.json().catch(() => ({}));
  if (typeof window !== "undefined") window.dispatchEvent(new Event("wajeeh:credits-updated"));
  if (!response.ok) {
    const error = new Error(result.error || "The credit request failed");
    error.status = response.status;
    error.code = result.code;
    error.details = result.details;
    throw error;
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event("wajeeh:credits-updated"));
  return result;
}

export const reserveMessageCredit = (idempotencyKey) => creditRequest("/api/credits/message", idempotencyKey);
