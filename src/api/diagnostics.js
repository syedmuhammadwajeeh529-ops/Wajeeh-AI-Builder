export async function runProjectDiagnostics(projectId) {
  const response = await fetch(`/api/diagnostics/${encodeURIComponent(projectId)}/run`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || "Project diagnostics failed");
    error.status = response.status;
    error.code = result.code;
    throw error;
  }
  return result;
}
