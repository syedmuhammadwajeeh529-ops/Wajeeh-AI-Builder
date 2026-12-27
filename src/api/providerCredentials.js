async function request(path, options = {}) {
  const response = await fetch(path, {
    credentials: "include",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || "Provider credential request failed");
    error.status = response.status;
    error.code = result.code;
    throw error;
  }
  return result;
}

export async function listProviderCredentials() {
  return request("/api/provider-credentials");
}

export async function saveProviderCredential(providerKey, apiKey) {
  return request(`/api/provider-credentials/${encodeURIComponent(providerKey)}`, {
    method: "PUT",
    body: JSON.stringify({ apiKey }),
  });
}

export async function deleteProviderCredential(providerKey) {
  return request(`/api/provider-credentials/${encodeURIComponent(providerKey)}`, {
    method: "DELETE",
  });
}
