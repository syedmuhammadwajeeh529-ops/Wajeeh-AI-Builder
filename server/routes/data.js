import { Router } from "express";
import { randomUUID } from "node:crypto";
import { getDatabasePool } from "../db.js";

const router = Router();
const ALLOWED_ENTITIES = new Set([
  "AIProviderConfig",
  "ChatConversation",
  "ChatMessage",
  "GenerationHistory",
  "Project",
  "ProjectFile",
  "ProjectVersion",
]);
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 200;

function parseData(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function formatRecord(row) {
  const data = parseData(row.data);
  return {
    ...data,
    id: row.id,
    created_by_id: row.owner_id,
    created_date: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updated_date: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

function normalisePayload(input) {
  const data = parseData(input);
  const result = { ...data };
  delete result.id;
  delete result.created_by_id;
  delete result.created_date;
  delete result.updated_date;
  return result;
}

function mergeRecordData(current, input) {
  const patch = normalisePayload(input);
  const next = { ...current, ...(patch.$set && typeof patch.$set === "object" ? patch.$set : patch) };
  for (const field of Object.keys(patch.$unset || {})) delete next[field];
  delete next.$set;
  delete next.$unset;
  return next;
}

function dateValue(value, fallback) {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date;
}

function fieldExpression(field) {
  if (field === "id") return "id";
  if (field === "created_by_id") return "owner_id";
  if (field === "created_date") return "created_at";
  if (field === "updated_date") return "updated_at";
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(field)) throw new Error("Unsupported filter field");
  return `JSON_UNQUOTE(JSON_EXTRACT(data, '$."${field}"'))`;
}

function buildFilter(filter, clauses, values) {
  if (!filter || typeof filter !== "object" || Array.isArray(filter)) return;
  for (const [field, expected] of Object.entries(filter)) {
    if (field === "$and" || field === "$or") {
      if (!Array.isArray(expected) || !expected.length) continue;
      const nested = expected.map((item) => {
        const localClauses = [];
        const localValues = [];
        buildFilter(item, localClauses, localValues);
        return { sql: localClauses.length ? localClauses.join(" AND ") : "1=1", values: localValues };
      });
      clauses.push(`(${nested.map((item) => `(${item.sql})`).join(field === "$and" ? " AND " : " OR ")})`);
      for (const item of nested) values.push(...item.values);
      continue;
    }

    const expression = fieldExpression(field);
    if (expected && typeof expected === "object" && !Array.isArray(expected)) {
      for (const [operator, operand] of Object.entries(expected)) {
        if (operator === "$in" && Array.isArray(operand)) {
          if (!operand.length) clauses.push("1=0");
          else {
            clauses.push(`${expression} IN (${operand.map(() => "?").join(", ")})`);
            values.push(...operand.map(String));
          }
        } else if (operator === "$ne") {
          clauses.push(`(${expression} IS NULL OR ${expression} <> ?)`);
          values.push(String(operand));
        } else if (operator === "$regex") {
          const pattern = String(operand);
          if (pattern.length > 128) throw new Error("Regex filter is too long");
          clauses.push(`REGEXP_LIKE(${expression}, ?, 'i')`);
          values.push(pattern);
        } else if (["$gt", "$gte", "$lt", "$lte"].includes(operator)) {
          const sqlOperator = { $gt: ">", $gte: ">=", $lt: "<", $lte: "<=" }[operator];
          clauses.push(`${expression} ${sqlOperator} ?`);
          values.push(String(operand));
        }
      }
    } else if (expected === null) {
      clauses.push(`${expression} IS NULL`);
    } else {
      clauses.push(`${expression} = ?`);
      values.push(String(expected));
    }
  }
}

function buildWhere(entity, ownerId, filter) {
  const clauses = ["entity = ?", "owner_id = ?"];
  const values = [entity, ownerId];
  buildFilter(filter, clauses, values);
  return { sql: clauses.join(" AND "), values };
}

function encodeCursor(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

export function decodeCursor(value) {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(String(value), "base64url").toString("utf8"));
    if (
      !parsed ||
      typeof parsed.id !== "string" ||
      !parsed.id ||
      parsed.id.length > 128 ||
      typeof parsed.descending !== "boolean" ||
      !["created_at", "updated_at", "id"].includes(parsed.sort)
    ) return null;
    if (parsed.sort === "id") {
      if (typeof parsed.value !== "string" || !parsed.value || parsed.value.length > 128) return null;
    } else if (typeof parsed.value !== "string" || !Number.isFinite(Date.parse(parsed.value))) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function assertProjectAccess(connection, entity, data, ownerId) {
  if (entity === "Project" || !data.project_id) return;
  const [projects] = await connection.execute(
    "SELECT id FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ? LIMIT 1",
    [String(data.project_id), ownerId],
  );
  if (!projects.length) {
    const error = new Error("Project not found");
    error.status = 404;
    throw error;
  }
}

async function insertRecord(connection, entity, input, ownerId) {
  // Project creation is serialized per account, including bulk creation.
  if (entity === "Project") {
    await connection.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", [ownerId]);
    const [plans] = await connection.execute(
      `SELECT p.code FROM user_subscriptions s JOIN subscription_plans p ON p.id = s.plan_id
       WHERE s.user_id = ? AND s.status = 'active' AND p.is_active = TRUE
         AND s.starts_at <= UTC_TIMESTAMP(3) AND (s.ends_at IS NULL OR s.ends_at > UTC_TIMESTAMP(3))
       ORDER BY s.starts_at DESC LIMIT 1`, [ownerId]);
    // Accounts without a provisioned subscription default to Free.
    if (!plans.length || plans[0].code === "free") {
      const [counts] = await connection.execute(
        "SELECT COUNT(*) AS total FROM app_records WHERE entity = 'Project' AND owner_id = ?", [ownerId]);
      if (Number(counts[0].total) >= 25) {
        const error = new Error("The Free plan allows up to 25 projects. Delete a project to create another.");
        error.status = 429;
        error.code = "PROJECT_LIMIT";
        throw error;
      }
    }
  }
  const source = parseData(input);
  const id = String(source.id || randomUUID());
  const data = normalisePayload(source);
  const projectId = entity === "Project" ? id : (data.project_id ? String(data.project_id) : null);
  await assertProjectAccess(connection, entity, data, ownerId);
  const now = new Date();
  const createdAt = dateValue(source.created_date, now);
  const updatedAt = dateValue(source.updated_date, createdAt);
  await connection.execute(
    `INSERT IGNORE INTO app_records
      (id, entity, owner_id, project_id, data, created_at, updated_at)
     VALUES (?, ?, ?, ?, CAST(? AS JSON), ?, ?)`,
    [id, entity, ownerId, projectId, JSON.stringify(data), createdAt, updatedAt],
  );
  const [rows] = await connection.execute(
    "SELECT id, owner_id, data, created_at, updated_at FROM app_records WHERE entity = ? AND id = ? AND owner_id = ?",
    [entity, id, ownerId],
  );
  return rows.length ? formatRecord(rows[0]) : null;
}

async function findRecord(connection, entity, id, ownerId) {
  const [rows] = await connection.execute(
    "SELECT id, owner_id, data, created_at, updated_at FROM app_records WHERE entity = ? AND id = ? AND owner_id = ? LIMIT 1",
    [entity, String(id), ownerId],
  );
  return rows[0] ? formatRecord(rows[0]) : null;
}

async function listRecords(connection, entity, ownerId, filter, options = {}) {
  const { sql, values } = buildWhere(entity, ownerId, filter);
  const requestedSort = String(options.sort || "-created_date");
  const descending = requestedSort.startsWith("-");
  const sortName = requestedSort.replace(/^-/, "");
  const sortColumn = ({ created_date: "created_at", updated_date: "updated_at", id: "id" })[sortName];
  if (!sortColumn && !/^[A-Za-z][A-Za-z0-9_]*$/.test(sortName)) throw new Error("Unsupported sort field");
  const sortExpression = sortColumn || (sortName === "version_number"
    ? "CAST(JSON_UNQUOTE(JSON_EXTRACT(data, '$.version_number')) AS UNSIGNED)"
    : `JSON_UNQUOTE(JSON_EXTRACT(data, '$."${sortName}"'))`);

  const limit = Math.min(Math.max(Number.parseInt(options.limit, 10) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const cursor = decodeCursor(options.cursor);
  let cursorSql = "";
  const queryValues = [...values];
  if (cursor && sortColumn && cursor.sort === sortColumn && cursor.descending === descending) {
    const comparator = descending ? "<" : ">";
    cursorSql = ` AND (${sortColumn} ${comparator} ? OR (${sortColumn} = ? AND id > ?))`;
    const cursorValue = sortColumn === "id"
      ? cursor.value
      : new Date(cursor.value).toISOString().slice(0, 23).replace("T", " ");
    queryValues.push(cursorValue, cursorValue, cursor.id);
  }

  const [rows] = await connection.execute(
    `SELECT id, owner_id, data, created_at, updated_at
     FROM app_records WHERE ${sql}${cursorSql}
     ORDER BY ${sortExpression} ${descending ? "DESC" : "ASC"}, id ASC LIMIT ?`,
    [...queryValues, limit + 1],
  );
  const hasMore = rows.length > limit;
  const items = rows.slice(0, limit).map(formatRecord);
  const last = items.at(-1);
  const nextCursor = hasMore && last && sortColumn
    ? encodeCursor({
        sort: sortColumn,
        descending,
        value: sortColumn === "id" ? last.id : (sortColumn === "created_at" ? last.created_date : last.updated_date),
        id: last.id,
      })
    : null;
  return { items, has_more: hasMore, next_cursor: nextCursor };
}

function validateEntity(entity) {
  if (!ALLOWED_ENTITIES.has(entity)) {
    const error = new Error("Unsupported data entity");
    error.status = 400;
    throw error;
  }
}

router.post("/", async (request, response, next) => {
  const { entity, operation, id, data, filter, options } = request.body || {};
  try {
    validateEntity(entity);
    const ownerId = String(request.user.id);
    const pool = getDatabasePool();

    if (operation === "get") {
      const record = await findRecord(pool, entity, id, ownerId);
      if (!record) return response.status(404).json({ error: "Record not found" });
      return response.json(record);
    }

    if (operation === "create") {
      if (entity === "Project") {
        const connection = await pool.getConnection();
        try {
          await connection.beginTransaction();
          const record = await insertRecord(connection, entity, data, ownerId);
          await connection.commit();
          return response.status(201).json(record);
        } catch (error) {
          await connection.rollback();
          throw error;
        } finally {
          connection.release();
        }
      }
      const record = await insertRecord(pool, entity, data, ownerId);
      return response.status(201).json(record);
    }

    if (operation === "bulkCreate") {
      if (!Array.isArray(data) || data.length > 100) return response.status(400).json({ error: "Provide up to 100 records" });
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const records = [];
        for (const item of data) records.push(await insertRecord(connection, entity, item, ownerId));
        await connection.commit();
        return response.status(201).json(records.filter(Boolean));
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    }

    if (operation === "update") {
      const current = await findRecord(pool, entity, id, ownerId);
      if (!current) return response.status(404).json({ error: "Record not found" });
      const nextData = mergeRecordData(normalisePayload(current), data);
      await assertProjectAccess(pool, entity, nextData, ownerId);
      const projectId = entity === "Project" ? String(id) : (nextData.project_id ? String(nextData.project_id) : null);
      await pool.execute(
        "UPDATE app_records SET project_id = ?, data = CAST(? AS JSON), updated_at = CURRENT_TIMESTAMP(3) WHERE entity = ? AND id = ? AND owner_id = ?",
        [projectId, JSON.stringify(nextData), entity, String(id), ownerId],
      );
      return response.json(await findRecord(pool, entity, id, ownerId));
    }

    if (operation === "delete") {
      const [result] = await pool.execute(
        "DELETE FROM app_records WHERE entity = ? AND id = ? AND owner_id = ?",
        [entity, String(id), ownerId],
      );
      if (!result.affectedRows) return response.status(404).json({ error: "Record not found" });
      if (entity === "Project") {
        await pool.execute("DELETE FROM project_version_snapshots WHERE project_id = ? AND owner_id = ?", [String(id), ownerId]);
        await pool.execute("DELETE FROM project_entity_definitions WHERE project_id = ? AND owner_id = ?", [String(id), ownerId]);
        await pool.execute("DELETE FROM user_uploads WHERE project_id = ? AND owner_id = ?", [String(id), ownerId]);
      }
      if (entity === "ProjectVersion") {
        await pool.execute("DELETE FROM project_version_snapshots WHERE version_id = ? AND owner_id = ?", [String(id), ownerId]);
      }
      return response.json({ success: true });
    }

    if (operation === "filter" || operation === "list") {
      const result = await listRecords(pool, entity, ownerId, operation === "list" ? {} : filter, options);
      return response.json(result);
    }

    if (operation === "count") {
      const where = buildWhere(entity, ownerId, filter);
      const [rows] = await pool.execute(`SELECT COUNT(*) AS total FROM app_records WHERE ${where.sql}`, where.values);
      return response.json({ count: Number(rows[0].total) });
    }

    if (operation === "deleteMany") {
      const where = buildWhere(entity, ownerId, filter);
      const [result] = await pool.execute(`DELETE FROM app_records WHERE ${where.sql}`, where.values);
      return response.json({ deleted: result.affectedRows });
    }

    if (operation === "updateMany") {
      const where = buildWhere(entity, ownerId, filter);
      const [rows] = await pool.execute(
        `SELECT id, data FROM app_records WHERE ${where.sql}`,
        where.values,
      );
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        for (const row of rows) {
          const nextData = mergeRecordData(parseData(row.data), data);
          await assertProjectAccess(connection, entity, nextData, ownerId);
          const projectId = entity === "Project" ? row.id : (nextData.project_id ? String(nextData.project_id) : null);
          await connection.execute(
            "UPDATE app_records SET project_id = ?, data = CAST(? AS JSON), updated_at = CURRENT_TIMESTAMP(3) WHERE entity = ? AND id = ? AND owner_id = ?",
            [projectId, JSON.stringify(nextData), entity, row.id, ownerId],
          );
        }
        await connection.commit();
        return response.json({ updated: rows.length });
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    }

    return response.status(400).json({ error: "Unsupported data operation" });
  } catch (error) {
    if (error.status) return response.status(error.status).json({ error: error.message });
    next(error);
  }
});

export default router;
