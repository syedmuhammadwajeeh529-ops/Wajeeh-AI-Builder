async function request(path, data, { signal } = {}) {
  const response = await fetch(path, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data ?? {}),
    signal,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || "The AI request failed");
    error.status = response.status;
    error.code = result.code;
    throw error;
  }
  const usageKey = response.headers.get("X-Usage-Key");
  return usageKey ? { ...result, usageKey } : result;
}

// These client functions preserve the interface used by the existing React
// screens while all provider calls and credentials stay inside the Express API.
export const askProjectQuestions = ({ data }) => request("/api/ai/questions", data);
export const planProject = ({ data }) => request("/api/ai/plan", data);
export const approveGenerationPlan = ({ data }) => request("/api/ai/approve", data);
export const generateFileBatch = ({ data, signal }) => request("/api/ai/files", data, { signal });
export const modifyProjectFiles = ({ data }) => request("/api/ai/modify", data);
export const testProvider = ({ data }) => request("/api/ai/test-provider", data);
export const completeText = ({ data }) => request("/api/ai/complete-text", data);

export const finalizeGenerationUsage = ({ data }) => request("/api/ai/finalize", data);
export const cancelGenerationJob = ({ data }) => request("/api/ai/cancel", data);
