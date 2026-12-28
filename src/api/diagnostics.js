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

async function runtimeRequest(projectId, action, method = "POST") {
  const response = await fetch(`/api/diagnostics/${encodeURIComponent(projectId)}/runtime/${action}`, {
    method,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || "Project runtime request failed");
    error.status = response.status;
    error.code = result.code;
    error.logs = result.logs;
    throw error;
  }
  return result;
}

export function startProjectRuntime(projectId) {
  return runtimeRequest(projectId, "start");
}

export function getProjectRuntimeLogs(projectId) {
  return runtimeRequest(projectId, "logs", "GET");
}

export function stopProjectRuntime(projectId) {
  return runtimeRequest(projectId, "stop");
}
