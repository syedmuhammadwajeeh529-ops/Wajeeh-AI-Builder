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

async function diagnosticsGet(projectId, action) {
  const response = await fetch(`/api/diagnostics/${encodeURIComponent(projectId)}/${action}`, {
    method: "GET",
    credentials: "include",
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || "Project diagnostics request failed");
    error.status = response.status;
    error.code = result.code;
    throw error;
  }
  return result;
}

export function getProjectSandboxStatus(projectId) {
  return diagnosticsGet(projectId, "sandbox/status");
}

export function getProjectDiagnosticRuns(projectId) {
  return diagnosticsGet(projectId, "runs");
}

export function runProjectSandboxChecks(projectId) {
  return diagnosticsRequest(projectId, "test");
}
