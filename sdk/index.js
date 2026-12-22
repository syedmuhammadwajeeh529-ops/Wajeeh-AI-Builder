// Wajeeh Codes SDK: shared browser and Node.js client.
export function createClient({ baseUrl, fetch: transport = globalThis.fetch } = {}) {
  if (typeof baseUrl !== "string" || !baseUrl.trim()) throw new TypeError("baseUrl is required");
  if (typeof transport !== "function") throw new TypeError("fetch is required");
  const base = baseUrl.replace(/\/+$/, "");
  async function request(path, method, body) {
    const response = await transport(base + path, {
      method,
      credentials: "include",
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) throw new Error("Wajeeh SDK request failed (" + response.status + ")");
    if (response.status === 204) return null;
    return response.json();
  }
  function entity(name) {
    if (typeof name !== "string" || !name.trim()) throw new TypeError("Entity name is required");
    const path = "/entities/" + encodeURIComponent(name);
    const record = (id) => {
      if (id === undefined || id === null || String(id) === "") throw new TypeError("Record ID is required");
      return path + "/" + encodeURIComponent(String(id));
    };
    return {
      list: () => request(path, "GET"),
      create: (data) => request(path, "POST", data),
      get: (id) => request(record(id), "GET"),
      update: (id, data) => request(record(id), "PATCH", data),
      delete: (id) => request(record(id), "DELETE"),
    };
  }
  return { entities: { of: entity } };
}
