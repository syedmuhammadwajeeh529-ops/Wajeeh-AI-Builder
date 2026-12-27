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
  const response = await fetch("/api/data", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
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
    count: async (filter = {}) => (await request({ entity, operation: "count", filter })).count,
  };
}

export const dataClient = {
  entities: Object.fromEntries(ENTITY_NAMES.map((entity) => [entity, createEntityClient(entity)])),
};

export async function uploadProjectFile(file, projectId) {
  const response = await fetch("/api/uploads?projectId=" + encodeURIComponent(projectId), {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/octet-stream",
      "X-File-Name": encodeURIComponent(file.name),
      "X-File-Mime-Type": file.type || "application/octet-stream",
    },
    body: file,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || "The file could not be uploaded");
    error.status = response.status;
    error.code = result.code;
    throw error;
  }
  return result;
}

export async function deleteProjectUpload(id) {
  const response = await fetch("/api/uploads/" + encodeURIComponent(id), {
    method: "DELETE",
    credentials: "include",
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "The uploaded file could not be removed");
  return result;
}
