import { getDatabasePool } from "../db.js";
import { validateEntityDefinition } from "./schema.js";

function failure(message, status) {
  return Object.assign(new Error(message), { status });
}

function format(row) {
  return {
    projectId: row.project_id,
    definition: typeof row.definition === "string" ? JSON.parse(row.definition) : row.definition,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function assertProject(connection, ownerId, projectId) {
  const [rows] = await connection.execute(
    "SELECT id FROM app_records WHERE entity = 'Project' AND id = ? AND owner_id = ? LIMIT 1",
    [projectId, ownerId],
  );
  if (!rows.length) throw failure("Project not found", 404);
}

const columns = "project_id, definition, revision, created_at, updated_at";

export async function createEntityDefinition(ownerId, projectId, input) {
  const definition = validateEntityDefinition(input);
  const pool = getDatabasePool();
  await assertProject(pool, ownerId, projectId);
  try {
    await pool.execute(
      "INSERT INTO project_entity_definitions (project_id, owner_id, name, definition) VALUES (?, ?, ?, CAST(? AS JSON))",
      [projectId, ownerId, definition.name, JSON.stringify(definition)],
    );
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") throw failure("Entity already exists", 409);
    throw error;
  }
  return getEntityDefinition(ownerId, projectId, definition.name);
}

export async function getEntityDefinition(ownerId, projectId, name) {
  const pool = getDatabasePool();
  await assertProject(pool, ownerId, projectId);
  const [rows] = await pool.execute(
    `SELECT ${columns} FROM project_entity_definitions WHERE project_id = ? AND owner_id = ? AND name = ?`,
    [projectId, ownerId, name],
  );
  if (!rows.length) throw failure("Entity not found", 404);
  return format(rows[0]);
}

export async function listEntityDefinitions(ownerId, projectId) {
  const pool = getDatabasePool();
  await assertProject(pool, ownerId, projectId);
  const [rows] = await pool.execute(
    `SELECT ${columns} FROM project_entity_definitions WHERE project_id = ? AND owner_id = ? ORDER BY name`,
    [projectId, ownerId],
  );
  return rows.map(format);
}

export async function updateEntityDefinition(ownerId, projectId, name, input, expectedRevision) {
  const definition = validateEntityDefinition(input);
  if (definition.name !== name) throw failure("Entity renaming is not supported", 400);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw failure("Invalid revision", 400);
  const pool = getDatabasePool();
  await assertProject(pool, ownerId, projectId);
  const [result] = await pool.execute(
    "UPDATE project_entity_definitions SET definition = CAST(? AS JSON), revision = revision + 1 WHERE project_id = ? AND owner_id = ? AND name = ? AND revision = ?",
    [JSON.stringify(definition), projectId, ownerId, name, expectedRevision],
  );
  if (!result.affectedRows) {
    await getEntityDefinition(ownerId, projectId, name);
    throw failure("Entity revision conflict", 409);
  }
  return getEntityDefinition(ownerId, projectId, name);
}

export async function deleteEntityDefinition(ownerId, projectId, name, expectedRevision) {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw failure("Invalid revision", 400);
  const pool = getDatabasePool();
  await assertProject(pool, ownerId, projectId);
  const [result] = await pool.execute(
    "DELETE FROM project_entity_definitions WHERE project_id = ? AND owner_id = ? AND name = ? AND revision = ?",
    [projectId, ownerId, name, expectedRevision],
  );
  if (!result.affectedRows) {
    await getEntityDefinition(ownerId, projectId, name);
    throw failure("Entity revision conflict", 409);
  }
}
