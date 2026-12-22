import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { getDatabasePool } from "../db.js";
import { getEntityDefinition } from "../entities/repository.js";
import { createEntityRecordSchema } from "../entities/schema.js";

const router = Router();
const projectIdSchema = z.string().min(1).max(128);
const entityNameSchema = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/);
const recordIdSchema = z.string().min(1).max(128);
const payloadSchema = z.object({ data: z.record(z.string(), z.unknown()) }).strict();
const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(100),
}).strict();

router.param("projectId", (req, res, next, value) => {
  if (!projectIdSchema.safeParse(value).success) return res.status(400).json({ error: "Invalid project" });
  next();
});
router.param("name", (req, res, next, value) => {
  if (!entityNameSchema.safeParse(value).success) return res.status(400).json({ error: "Invalid entity name" });
  next();
});
router.param("recordId", (req, res, next, value) => {
  if (!recordIdSchema.safeParse(value).success) return res.status(400).json({ error: "Invalid record ID" });
  next();
});

function formatRecord(row) {
  const data = typeof row.data === "string" ? JSON.parse(row.data) : row.data;
  return {
    ...data,
    id: row.id,
    project_id: row.project_id,
    created_by_id: row.owner_id,
    created_date: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updated_date: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

function handle(fn) {
  return async (req, res, next) => {
    try {
      await fn(req, res, String(req.user.id));
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: "Invalid record data", issues: error.issues });
      if (error.status) return res.status(error.status).json({ error: error.message });
      next(error);
    }
  };
}

async function loadEntity(ownerId, projectId, name) {
  const stored = await getEntityDefinition(ownerId, projectId, name);
  return { definition: stored.definition, schema: createEntityRecordSchema(stored.definition) };
}

async function findRecord(ownerId, projectId, name, id) {
  const [rows] = await getDatabasePool().execute(
    `SELECT id, owner_id, project_id, data, created_at, updated_at
     FROM app_records
     WHERE entity = ? AND id = ? AND project_id = ? AND owner_id = ?
     LIMIT 1`,
    [name, id, projectId, ownerId],
  );
  return rows[0] ? formatRecord(rows[0]) : null;
}

router.get("/projects/:projectId/entities/:name", handle(async (req, res, ownerId) => {
  const { projectId, name } = req.params;
  await loadEntity(ownerId, projectId, name);
  const query = listQuerySchema.parse(req.query);
  const [rows] = await getDatabasePool().execute(
    `SELECT id, owner_id, project_id, data, created_at, updated_at
     FROM app_records
     WHERE entity = ? AND project_id = ? AND owner_id = ?
     ORDER BY created_at DESC, id ASC
     LIMIT ?`,
    [name, projectId, ownerId, query.limit],
  );
  res.json({ items: rows.map(formatRecord) });
}));

router.post("/projects/:projectId/entities/:name", handle(async (req, res, ownerId) => {
  const { projectId, name } = req.params;
  const { schema } = await loadEntity(ownerId, projectId, name);
  const body = payloadSchema.parse(req.body);
  const data = schema.parse(body.data);
  const id = randomUUID();
  const pool = getDatabasePool();
  await pool.execute(
    `INSERT INTO app_records (id, entity, owner_id, project_id, data)
     VALUES (?, ?, ?, ?, CAST(? AS JSON))`,
    [id, name, ownerId, projectId, JSON.stringify(data)],
  );
  res.status(201).json(await findRecord(ownerId, projectId, name, id));
}));

router.get("/projects/:projectId/entities/:name/:recordId", handle(async (req, res, ownerId) => {
  const { projectId, name, recordId } = req.params;
  await loadEntity(ownerId, projectId, name);
  const record = await findRecord(ownerId, projectId, name, recordId);
  if (!record) return res.status(404).json({ error: "Record not found" });
  res.json(record);
}));

router.patch("/projects/:projectId/entities/:name/:recordId", handle(async (req, res, ownerId) => {
  const { projectId, name, recordId } = req.params;
  const { schema } = await loadEntity(ownerId, projectId, name);
  const body = payloadSchema.parse(req.body);
  const patch = schema.partial().parse(body.data);
  const current = await findRecord(ownerId, projectId, name, recordId);
  if (!current) return res.status(404).json({ error: "Record not found" });
  const nextData = schema.parse(Object.fromEntries(
    Object.entries({ ...current, ...patch }).filter(([key]) =>
      !["id", "project_id", "created_by_id", "created_date", "updated_date"].includes(key)),
  ));
  await getDatabasePool().execute(
    `UPDATE app_records SET data = CAST(? AS JSON), updated_at = CURRENT_TIMESTAMP(3)
     WHERE entity = ? AND id = ? AND project_id = ? AND owner_id = ?`,
    [JSON.stringify(nextData), name, recordId, projectId, ownerId],
  );
  res.json(await findRecord(ownerId, projectId, name, recordId));
}));

router.delete("/projects/:projectId/entities/:name/:recordId", handle(async (req, res, ownerId) => {
  const { projectId, name, recordId } = req.params;
  await loadEntity(ownerId, projectId, name);
  const [result] = await getDatabasePool().execute(
    "DELETE FROM app_records WHERE entity = ? AND id = ? AND project_id = ? AND owner_id = ?",
    [name, recordId, projectId, ownerId],
  );
  if (!result.affectedRows) return res.status(404).json({ error: "Record not found" });
  res.status(204).end();
}));

export default router;
