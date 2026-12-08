import { getAccessToken } from "@base44/sdk";

const ENTITY_NAMES = [
  "AIProviderConfig",
  "ChatConversation",
  "ChatMessage",
  "GenerationHistory",
  "Project",
  "ProjectFile",
  "ProjectVersion",
];

async function request(payload) {
  const token = getAccessToken();
  if (!token) throw new Error("Your session has expired. Please sign in again.");
  const response = await fetch("/api/data", {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || result.detail || "The data request failed");
    error.status = response.status;
    throw error;
  }
  return result;
}

function createEntityClient(entity) {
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

export const dataClient = {
  entities: Object.fromEntries(ENTITY_NAMES.map((entity) => [entity, createEntityClient(entity)])),
  migrationStatus: () => request({ entity: "Project", operation: "migrationStatus" }),
  migrationComplete: (migrationKey) => request({ entity: "Project", operation: "migrationComplete", migrationKey }),
};
