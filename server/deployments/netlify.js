const NETLIFY_API = "https://api.netlify.com/api/v1";

function providerError(code, message, status = 502) {
  return Object.assign(new Error(message), { status, code });
}

export async function netlifyRequest(path, token, options = {}) {
  let response;
  try {
    response = await fetch(`${NETLIFY_API}${path}`, {
      ...options,
      headers: { authorization: `Bearer ${token}`, ...(options.headers || {}) },
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw providerError("NETLIFY_NETWORK_ERROR", "Could not reach Netlify. Check the provider connection and try again.");
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw providerError("NETLIFY_AUTH_FAILED", "Netlify rejected the configured access token.", 400);
    }
    if (response.status === 404) throw providerError("NETLIFY_SITE_NOT_FOUND", "The configured Netlify site could not be found.", 400);
    throw providerError("NETLIFY_REQUEST_FAILED", `Netlify rejected the deployment request (HTTP ${response.status}).`);
  }
  if (response.status === 204) return {};
  try { return await response.json(); }
  catch { throw providerError("NETLIFY_INVALID_RESPONSE", "Netlify returned an invalid deployment response."); }
}

export async function deployToNetlify({ siteId, token, archive, onProgress = async () => {} }) {
  if (typeof siteId !== "string" || !/^[a-z0-9-]{3,200}$/i.test(siteId)) {
    throw providerError("NETLIFY_SITE_ID_INVALID", "The deployment profile needs a valid Netlify site ID.", 400);
  }
  if (!token || typeof token !== "string") {
    throw providerError("NETLIFY_TOKEN_MISSING", "Add the NETLIFY_AUTH_TOKEN project secret before deploying.", 400);
  }
  await onProgress("Uploading the immutable build artifact to Netlify.");
  let deploy = await netlifyRequest(`/sites/${encodeURIComponent(siteId)}/deploys`, token, {
    method: "POST",
    headers: { "content-type": "application/zip", accept: "application/json" },
    body: archive,
  });
  if (!deploy?.id) throw providerError("NETLIFY_DEPLOY_ID_MISSING", "Netlify did not return a deployment ID.");
  await onProgress("Netlify accepted the artifact and is processing the deployment.");

  for (let attempt = 0; attempt < 30; attempt += 1) {
    const state = String(deploy.state || "").toLowerCase();
    if (state === "ready") {
      return {
        providerDeploymentId: String(deploy.id),
        deploymentUrl: deploy.ssl_url || deploy.deploy_url || deploy.url || null,
      };
    }
    if (["error", "failed", "rejected"].includes(state)) {
      throw providerError("NETLIFY_DEPLOY_FAILED", "Netlify could not publish this deployment.");
    }
    if (attempt === 29) break;
    await new Promise((resolve) => setTimeout(resolve, 2000));
    deploy = await netlifyRequest(`/deploys/${encodeURIComponent(String(deploy.id))}`, token, {
      method: "GET", headers: { accept: "application/json" },
    });
  }
  throw providerError("NETLIFY_DEPLOY_TIMEOUT", "Netlify is still processing this deployment. Check its status in Netlify before retrying.");
}
