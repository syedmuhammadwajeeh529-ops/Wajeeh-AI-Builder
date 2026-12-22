import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import {
  createEntityDefinition, getEntityDefinition, listEntityDefinitions,
  updateEntityDefinition, deleteEntityDefinition,
} from "../entities/repository.js";

test("entity definitions persist per project with ownership and revision checks", async (t) => {
  const pool = getDatabasePool();
  const owner = randomUUID();
  const project = randomUUID();
  const other = randomUUID();
  const definition = { name: "Product", fields: { title: { type: "string", required: true } } };
  t.after(async () => {
    await pool.execute("DELETE FROM project_entity_definitions WHERE project_id = ?", [project]);
    await pool.execute("DELETE FROM app_records WHERE entity = 'Project' AND id = ?", [project]);
    await closeDatabasePool();
  });
  await pool.execute(
    "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'Project', ?, ?, CAST(? AS JSON))",
    [project, owner, project, JSON.stringify({})],
  );
  const created = await createEntityDefinition(owner, project, definition);
  assert.equal(created.revision, 1);
  assert.equal(created.definition.fields.title.required, true);
  assert.equal((await listEntityDefinitions(owner, project)).length, 1);
  await assert.rejects(createEntityDefinition(owner, project, definition), { status: 409 });
  await assert.rejects(getEntityDefinition(other, project, "Product"), { status: 404 });
  await assert.rejects(listEntityDefinitions(other, project), { status: 404 });
  await assert.rejects(createEntityDefinition(other, project, definition), { status: 404 });
  const changed = { ...definition, fields: { ...definition.fields, stock: { type: "integer" } } };
  const updated = await updateEntityDefinition(owner, project, "Product", changed, 1);
  assert.equal(updated.revision, 2);
  assert.equal((await getEntityDefinition(owner, project, "Product")).definition.fields.stock.type, "integer");
  await assert.rejects(updateEntityDefinition(owner, project, "Product", definition, 1), { status: 409 });
  await assert.rejects(deleteEntityDefinition(owner, project, "Product", 1), { status: 409 });
  await assert.rejects(deleteEntityDefinition(other, project, "Product", 2), { status: 404 });
  await deleteEntityDefinition(owner, project, "Product", 2);
  assert.deepEqual(await listEntityDefinitions(owner, project), []);
  await assert.rejects(getEntityDefinition(owner, project, "Product"), { status: 404 });
});
