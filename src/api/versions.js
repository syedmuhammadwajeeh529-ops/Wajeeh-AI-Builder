export async function versionRequest(action, projectId, versionId, details, compareVersionId) {
  const response = await fetch("/api/versions", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, projectId, versionId, details, compareVersionId }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Version request failed");
  return result;
}
