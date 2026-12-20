import { Router } from "express";
import { randomUUID } from "node:crypto";
import { getDatabasePool } from "../db.js";
import { assertActiveProjectQuota } from "../projectLimits.js";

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

function decodeCursor(value) {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(String(value), "base64url").toString("utf8"));
    if (!parsed || typeof parsed.id !== "string" || !["created_at", "updated_at", "id"].includes(parsed.sort)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function normaliseProjectFilePath(rawPath) {
  const path = String(rawPath ?? "").split(String.fromCharCode(92)).join("/").trim();
  const segments = path.split("/");
  const filename = segments.at(-1) || "";
  const unsafe =
    !path ||
    path.length > 240 ||
    path.startsWith("/") ||
    /^[a-z]:/i.test(path) ||
    path.includes(String.fromCharCode(0)) ||
    segments.length > 20 ||
    segments.some((segment) => !segment || segment === "." || segment === ".." || segment.toLowerCase() === ".git" || segment.toLowerCase() === "node_modules") ||
    (/^\.env(?:\..+)?$/i.test(filename) && !/^\.env\.(example|sample|template)$/i.test(filename));
  if (unsafe) {
    const error = new Error("Project file paths must be relative, unique, and must not target protected folders or secret files.");
    error.status = 400;
    error.code = "INVALID_PROJECT_FILE_PATH";
    throw error;
  }
  return path;
}

export export function validateProjectFileData(data) {
  data.path = normaliseProjectFilePath(data.path);
  const content = typeof data.content === "string" ? data.content : "";
  if (content.length > 512_000) {
    const error = new Error("A project source file cannot exceed 512 KB.");
    error.status = 413;
    error.code = "PROJECT_FILE_TOO_LARGE";
    throw error;
  }
  data.content = content;
  return data;
}

async function assertUniqueProjectFilePath(connection, data, ownerId, recordId = "") {
  const [rows] = await connection.execute(
    `SELECT id FROM app_records
     WHERE entity = 'ProjectFile' AND owner_id = ? AND project_id = ?
       AND LOWER(JSON_UNQUOTE(JSON_EXTRACT(data, '$.path'))) = LOWER(?) AND id <> ?
     LIMIT 1`,
    [ownerId, String(data.project_id), String(data.path), String(recordId)],
  );
  if (rows.length) {
    const error = new Error("A file or folder already exists at that path in this project.");
    error.status = 409;
    error.code = "PROJECT_FILE_PATH_EXISTS";
    throw error;
  }
}

async function assertProjectAccess(connection, entity, data, ownerId) {
  if (entity === "Project" || !data.project_id) return;
  const [projects] = await connection.execute(
    "SELECT id FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ? LIMIT 1 FOR UPDATE",
    [String(data.project_id), ownerId],
  );
  if (!projects.length) {
    const error = new Error("Project not found");
    error.status = 404;
    throw error;
  }
}

async function insertRecord(connection, entity, input, ownerId) {
  const source = parseData(input);
  const id = String(source.id || randomUUID());
  const data = normalisePayload(source);
  const projectId = entity === "Project" ? id : (data.project_id ? String(data.project_id) : null);
  if (entity === "Project") await assertActiveProjectQuota(connection, ownerId);
  if (entity === "ProjectFile") {
    if (!data.project_id) {
      const error = new Error("A project file must belong to a project.");
      error.status = 400;
      throw error;
    }
    validateProjectFileData(data);
  }
  await assertProjectAccess(connection, entity, data, ownerId);
  if (entity === "ProjectFile") await assertUniqueProjectFilePath(connection, data, ownerId, id);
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
      const connection = entity === "ProjectFile" ? await pool.getConnection() : pool;
      const transactional = entity === "ProjectFile";
      try {
        if (transactional) await connection.beginTransaction();
        const current = await findRecord(connection, entity, id, ownerId);
        if (!current) {
          if (transactional) await connection.rollback();
          return response.status(404).json({ error: "Record not found" });
        }
        const nextData = mergeRecordData(normalisePayload(current), data);
        if (entity === "ProjectFile" && !nextData.project_id) {
          const error = new Error("A project file must belong to a project.");
          error.status = 400;
          throw error;
        }
        if (entity === "ProjectFile") validateProjectFileData(nextData);
        await assertProjectAccess(connection, entity, nextData, ownerId);
        if (entity === "ProjectFile") await assertUniqueProjectFilePath(connection, nextData, ownerId, String(id));
        const projectId = entity === "Project" ? String(id) : (nextData.project_id ? String(nextData.project_id) : null);
        await connection.execute(
          "UPDATE app_records SET project_id = ?, data = CAST(? AS JSON), updated_at = CURRENT_TIMESTAMP(3) WHERE entity = ? AND id = ? AND owner_id = ?",
          [projectId, JSON.stringify(nextData), entity, String(id), ownerId],
        );
        if (transactional) await connection.commit();
        return response.json(await findRecord(connection, entity, id, ownerId));
      } catch (error) {
        if (transactional) await connection.rollback();
        throw error;
      } finally {
        if (transactional) connection.release();
      }
    }

    if (operation === "delete") {
      const [result] = await pool.execute(
        "DELETE FROM app_records WHERE entity = ? AND id = ? AND owner_id = ?",
        [entity, String(id), ownerId],
      );
      if (!result.affectedRows) return response.status(404).json({ error: "Record not found" });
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
          if (entity === "ProjectFile" && !nextData.project_id) {
            const error = new Error("A project file must belong to a project.");
            error.status = 400;
            throw error;
          }
          if (entity === "ProjectFile") validateProjectFileData(nextData);
          await assertProjectAccess(connection, entity, nextData, ownerId);
          if (entity === "ProjectFile") await assertUniqueProjectFilePath(connection, nextData, ownerId, String(row.id));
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
