// Wajeeh Codes SDK: shared browser and Node.js client.
export function createClient({ baseUrl = "/api/sdk", projectId, fetch: transport = globalThis.fetch } = {}) {
  if (typeof baseUrl !== "string" || !baseUrl.trim()) throw new TypeError("baseUrl is required");
  if (typeof projectId !== "string" || !projectId.trim()) throw new TypeError("projectId is required");
  if (typeof transport !== "function") throw new TypeError("fetch is required");
  const base = baseUrl.replace(/\/+$/, "") + "/projects/" + encodeURIComponent(projectId) + "/entities/";
  async function request(path, method, body) {
    const response = await transport(base + path, {
      method,
      credentials: "include",
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      let message = "Wajeeh SDK request failed (" + response.status + ")";
      try {
        const payload = await response.json();
        if (payload?.error) message = payload.error;
      } catch {
        // Keep the status-based message when the response is not JSON.
      }
      const error = new Error(message);
      error.status = response.status;
      throw error;
    }
    if (response.status === 204) return null;
    return response.json();
  }
  function entity(name) {
    if (typeof name !== "string" || !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(name)) {
      throw new TypeError("Entity name must start with a letter and contain only letters, numbers or underscores");
    }
    const path = encodeURIComponent(name);
    const record = (id) => {
      if (id === undefined || id === null || String(id) === "") throw new TypeError("Record ID is required");
      return path + "/" + encodeURIComponent(String(id));
    };
    return {
      list: (options = {}) => {
        const query = new URLSearchParams();
        if (options.limit !== undefined) query.set("limit", String(options.limit));
        return request(path + (query.size ? "?" + query.toString() : ""), "GET");
      },
      create: (data) => request(path, "POST", { data }),
      get: (id) => request(record(id), "GET"),
      update: (id, data) => request(record(id), "PATCH", { data }),
      delete: (id) => request(record(id), "DELETE"),
    };
  }
  return { entities: { of: entity } };
}
