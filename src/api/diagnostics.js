async function diagnosticsRequest(projectId, action, body = {}) {
  const response = await fetch(`/api/diagnostics/${encodeURIComponent(projectId)}/${action}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || "Project diagnostics request failed");
    error.status = response.status;
    error.code = result.code;
    error.logs = result.logs;
    error.errorGroups = result.errorGroups;
    error.stages = result.stages;
    throw error;
  }
  return result;
}

export function runProjectDiagnostics(projectId) {
  return diagnosticsRequest(projectId, "run");
}

export function proposeProjectRepairs(projectId) {
  return diagnosticsRequest(projectId, "repair", { providerKey: "auto" });
}

export function applyProjectRepair(projectId, proposalId, backupVersionId) {
  return diagnosticsRequest(projectId, "repair/apply", { proposalId, backupVersionId });
}
export function runProjectBuildTests(projectId) {
  return diagnosticsRequest(projectId, "execute");
}
