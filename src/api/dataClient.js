import { getAccessToken } from "@base44/sdk";

const call = async (entity, action, args = []) => {
  const token = getAccessToken();
  const response = await fetch("/api/data", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ entity, action, args }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error ?? `Data request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return payload.result;
};

const collection = (entity) => ({
  get: (id) => call(entity, "get", [id]),
  create: (values) => call(entity, "create", [values]),
  update: (id, values) => call(entity, "update", [id, values]),
  delete: (id) => call(entity, "delete", [id]),
  deleteMany: (query = {}) => call(entity, "deleteMany", [query]),
  bulkCreate: (values) => call(entity, "bulkCreate", [values]),
  updateMany: (query = {}, update = {}) => call(entity, "updateMany", [query, update]),
  filter: (query = {}, options = {}) => call(entity, "filter", [query, options]),
  list: (options = {}) => call(entity, "list", [options]),
  count: (query = {}) => call(entity, "count", [query]),
});

export const dataClient = {
  entities: Object.fromEntries(
    ["AIProviderConfig", "ChatConversation", "ChatMessage", "GenerationHistory", "Project", "ProjectFile", "ProjectVersion"]
      .map((name) => [name, collection(name)]),
  ),
};

export const getLegacyMigrationStatus = () => call("Project", "migrationStatus");
export const markLegacyMigrationComplete = () => call("Project", "markMigrationComplete");
