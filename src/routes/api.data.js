import { createFileRoute } from "@tanstack/react-router";
import { createClientFromRequest } from "@base44/sdk";
import { env } from "cloudflare:workers";

const ENTITY_NAMES = new Set([
  "AIProviderConfig",
  "ChatConversation",
  "ChatMessage",
  "GenerationHistory",
  "Project",
  "ProjectFile",
  "ProjectVersion",
]);

const json = (body, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

const now = () => new Date().toISOString();
const makeId = () => crypto.randomUUID();

function matches(record, query = {}) {
  if (!query || typeof query !== "object") return true;
  return Object.entries(query).every(([key, expected]) => {
    if (key === "$and") return Array.isArray(expected) && expected.every((part) => matches(record, part));
    if (key === "$or") return Array.isArray(expected) && expected.some((part) => matches(record, part));
    const actual = record[key];
    if (expected && typeof expected === "object" && !Array.isArray(expected)) {
      if ("$regex" in expected) {
        try {
          return new RegExp(String(expected.$regex), String(expected.$options ?? "")).test(String(actual ?? ""));
        } catch {
          return false;
        }
      }
      if ("$in" in expected) return Array.isArray(expected.$in) && expected.$in.includes(actual);
      if ("$ne" in expected) return actual !== expected.$ne;
    }
    return JSON.stringify(actual) === JSON.stringify(expected);
  });
}

function sorted(records, sort) {
  if (!sort) return records;
  const descending = String(sort).startsWith("-");
  const field = descending ? String(sort).slice(1) : String(sort);
  return records.sort((a, b) => {
    const left = a[field] ?? "";
    const right = b[field] ?? "";
    const result = typeof left === "number" && typeof right === "number"
      ? left - right
      : String(left).localeCompare(String(right));
    return descending ? -result : result;
  });
}

async function getRows(db, entity, ownerId) {
  const result = await db.prepare(
    "SELECT id, data FROM app_records WHERE entity = ? AND owner_id = ?",
  ).bind(entity, ownerId).all();
  return (result.results ?? []).map((row) => ({ id: row.id, ...JSON.parse(row.data) }));
}

async function verifyProjectOwner(db, projectId, ownerId) {
  if (!projectId) return false;
  const row = await db.prepare(
    "SELECT id FROM app_records WHERE id = ? AND entity = 'Project' AND owner_id = ?",
  ).bind(projectId, ownerId).first();
  return Boolean(row);
}

async function persist(db, entity, ownerId, record) {
  const timestamp = now();
  const data = {
    ...record,
    created_by_id: ownerId,
    created_date: record.created_date ?? timestamp,
    updated_date: timestamp,
  };
  await db.prepare(
    "INSERT OR IGNORE INTO app_records (id, entity, owner_id, project_id, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).bind(data.id, entity, ownerId, data.project_id ?? null, JSON.stringify(data), data.created_date, timestamp).run();
  return data;
}

async function handleOperation(db, user, input) {
  const { entity, action, args = [] } = input;
  if (!Array.isArray(args)) throw new Error("Invalid operation arguments.");
  const ownerId = String(user.id);

  if (action === "migrationStatus") {
    const row = await db.prepare(
      "SELECT completed_at FROM app_migrations WHERE owner_id = ? AND migration_key = ?",
    ).bind(ownerId, "base44-records-v1").first();
    return { complete: Boolean(row), completed_at: row?.completed_at ?? null };
  }
  if (action === "markMigrationComplete") {
    const completedAt = now();
    await db.prepare(
      "INSERT OR REPLACE INTO app_migrations (owner_id, migration_key, completed_at) VALUES (?, ?, ?)",
    ).bind(ownerId, "base44-records-v1", completedAt).run();
    return { complete: true, completed_at: completedAt };
  }

  if (!ENTITY_NAMES.has(entity)) throw new Error("Unsupported data collection.");
  const [first, second] = args;

  if (action === "create") {
    const values = first ?? {};
    if (entity !== "Project" && values.project_id && !(await verifyProjectOwner(db, values.project_id, ownerId))) {
      throw new Error("Project not found.");
    }
    return persist(db, entity, ownerId, { ...values, id: makeId() });
  }

  if (action === "bulkCreate") {
    if (!Array.isArray(first) || first.length > 500) throw new Error("Invalid bulk-create payload.");
    const created = [];
    for (const values of first) {
      if (entity !== "Project" && values.project_id && !(await verifyProjectOwner(db, values.project_id, ownerId))) {
        throw new Error("Project not found.");
      }
      created.push(await persist(db, entity, ownerId, { ...values, id: values.id ?? makeId() }));
    }
    return created;
  }

  if (action === "get") {
    const row = await db.prepare(
      "SELECT data FROM app_records WHERE id = ? AND entity = ? AND owner_id = ?",
    ).bind(String(first), entity, ownerId).first();
    if (!row) throw new Error("Record not found.");
    return JSON.parse(row.data);
  }

  if (action === "update") {
    const row = await db.prepare(
      "SELECT data FROM app_records WHERE id = ? AND entity = ? AND owner_id = ?",
    ).bind(String(first), entity, ownerId).first();
    if (!row) throw new Error("Record not found.");
    const current = JSON.parse(row.data);
    const patch = second ?? {};
    const next = { ...current, ...patch, id: current.id, created_by_id: ownerId, updated_date: now() };
    if (entity === "Project" && next.project_id) throw new Error("Invalid project record.");
    if (next.project_id && !(await verifyProjectOwner(db, next.project_id, ownerId))) {
      throw new Error("Project not found.");
    }
    await db.prepare(
      "UPDATE app_records SET project_id = ?, data = ?, updated_at = ? WHERE id = ? AND entity = ? AND owner_id = ?",
    ).bind(next.project_id ?? null, JSON.stringify(next), next.updated_date, current.id, entity, ownerId).run();
    return next;
  }

  if (action === "delete") {
    const result = await db.prepare(
      "DELETE FROM app_records WHERE id = ? AND entity = ? AND owner_id = ?",
    ).bind(String(first), entity, ownerId).run();
    if (!result.meta?.changes) throw new Error("Record not found.");
    return { success: true };
  }

  if (["filter", "list", "count", "deleteMany", "updateMany"].includes(action)) {
    const query = action === "list" ? {} : (first ?? {});
    const options = action === "list" ? (first ?? {}) : (second ?? {});
    const records = sorted((await getRows(db, entity, ownerId)).filter((record) => matches(record, query)), options.sort);
    if (action === "count") return records.length;
    if (action === "deleteMany") {
      if (records.length) {
        await db.batch(records.map((record) => db.prepare(
          "DELETE FROM app_records WHERE id = ? AND entity = ? AND owner_id = ?",
        ).bind(record.id, entity, ownerId)));
      }
      return { deleted: records.length };
    }
    if (action === "updateMany") {
      const patch = options?.$set ?? options ?? {};
      const statements = [];
      for (const record of records) {
        const next = { ...record, ...patch, id: record.id, created_by_id: ownerId, updated_date: now() };
        if (next.project_id && !(await verifyProjectOwner(db, next.project_id, ownerId))) {
          throw new Error("Project not found.");
        }
        statements.push(db.prepare(
          "UPDATE app_records SET project_id = ?, data = ?, updated_at = ? WHERE id = ? AND entity = ? AND owner_id = ?",
        ).bind(next.project_id ?? null, JSON.stringify(next), next.updated_date, record.id, entity, ownerId));
      }
      if (statements.length) await db.batch(statements);
      return { updated: records.length };
    }
    const limit = Math.min(Math.max(Number(options.limit) || 50, 1), 200);
    const offset = Math.max(Number.parseInt(options.cursor ?? "0", 10) || 0, 0);
    const items = records.slice(offset, offset + limit);
    const hasMore = offset + items.length < records.length;
    return { items, has_more: hasMore, next_cursor: hasMore ? String(offset + items.length) : null };
  }

  throw new Error("Unsupported data operation.");
}

export const Route = createFileRoute("/api/data")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          if (!env.DB) return json({ error: "Database is not configured. Set up the Cloudflare D1 binding named DB." }, 503);
          const client = createClientFromRequest(request);
          const user = await client.auth.me();
          if (!user?.id) return json({ error: "Unauthorized" }, 401);
          const input = await request.json();
          if (!input || typeof input !== "object") return json({ error: "Invalid request." }, 400);
          const result = await handleOperation(env.DB, user, input);
          return json({ result });
        } catch (error) {
          const status = error?.status === 401 || error?.status === 403 ? 401 : 400;
          return json({ error: error?.message ?? "Data operation failed." }, status);
        }
      },
    },
  },
});
