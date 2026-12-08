const ENTITY_NAMES = [
  "AIProviderConfig",
  "ChatConversation",
  "ChatMessage",
  "GenerationHistory",
  "Project",
  "ProjectFile",
  "ProjectVersion",
];

function createRequester(fetchImpl) {
  return async function request(payload, { legacyToken } = {}) {
    const headers = { "Content-Type": "application/json" };
    if (legacyToken) headers.Authorization = `Bearer ${legacyToken}`;

    const response = await fetchImpl("/api/data", {
      method: "POST",
      credentials: "include",
      headers,
      body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(result.error || result.detail || "The data request failed");
      error.status = response.status;
      throw error;
    }
    return result;
  };
}

function createEntityClient(entity, request) {
  return {
    get: (id) => request({ entity, operation: "get", id }),
    create: (data) => request({ entity, operation: "create", data }),
    update: (id, data) => request({ entity, operation: "update", id, data }),
    delete: (id) => request({ entity, operation: "delete", id }),
    deleteMany: (filter) => request({ entity, operation: "deleteMany", filter }),
    updateMany: (filter, data) => request({ entity, operation: "updateMany", filter, data }),
    bulkCreate: (data) => request({ entity, operation: "bulkCreate", data }),
    filter: (filter = {}, options = {}) => request({ entity, operation: "filter", filter, options }),
    list: (options = {}) => request({ entity, operation: "list", options }),
    count: (filter = {}) => request({ entity, operation: "count", filter }),
  };
}

/**
 * Creates a MySQL data client. Normal requests authenticate using the first-party
 * HttpOnly session cookie; no browser-readable token or SDK is needed. The
 * isolated legacyMigration methods accept a short-lived Base44 token only while
 * importing old records, preserving the existing migration bridge.
 */
export function createDataClient(fetchImpl = (...args) => fetch(...args)) {
  const request = createRequester(fetchImpl);
  return {
    entities: Object.fromEntries(ENTITY_NAMES.map((entity) => [entity, createEntityClient(entity, request)])),
    migrationStatus: () => request({ entity: "Project", operation: "migrationStatus" }),
    migrationComplete: (migrationKey) => request({ entity: "Project", operation: "migrationComplete", migrationKey }),
    legacyMigration: {
      bulkCreate: (entity, data, token) => request(
        { entity, operation: "bulkCreate", data },
        { legacyToken: token },
      ),
      status: (token) => request(
        { entity: "Project", operation: "migrationStatus" },
        { legacyToken: token },
      ),
      complete: (migrationKey, token) => request(
        { entity: "Project", operation: "migrationComplete", migrationKey },
        { legacyToken: token },
      ),
    },
  };
}

export const dataClient = createDataClient();
