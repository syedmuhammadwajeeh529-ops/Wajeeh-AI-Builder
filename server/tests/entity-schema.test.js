import assert from "node:assert/strict";
import test from "node:test";
import { createEntityRecordSchema, validateEntityDefinition } from "../entities/schema.js";

const product = {
  name: "Product",
  description: "A store product",
  fields: {
    title: { type: "string", required: true },
    price: { type: "number", required: true },
    stock: { type: "integer" },
    active: { type: "boolean" },
    published: { type: "datetime" },
    metadata: { type: "json" },
  },
};

test("definitions normalize optional field requirements", () => {
  const result = validateEntityDefinition(product);
  assert.equal(result.fields.stock.required, false);
  assert.equal(result.fields.title.required, true);
  assert.equal(product.fields.stock.required, undefined);
});

test("reject invalid definitions and reserved or duplicate field names", () => {
  for (const definition of [
    { name: "Bad name", fields: { title: { type: "string" } } },
    { name: "Empty", fields: {} },
    { name: "Product", fields: { id: { type: "string" } } },
    { name: "Product", fields: { title: { type: "string" }, Title: { type: "string" } } },
    { name: "Product", fields: { price: { type: "unknown" } } },
    { name: "Product", fields: { price: { type: "number", extra: true } } },
    { name: "Product", fields: { price: { type: "number" } }, extra: true },
  ]) assert.equal(() => validateEntityDefinition(definition) instanceof Error, false), assert.throws(() => validateEntityDefinition(definition));
});

test("record validation enforces types, required fields and unknown fields", () => {
  const schema = createEntityRecordSchema(product);
  const valid = { title: "Tea", price: 12.5, stock: 4, active: true, published: "2026-01-01T00:00:00Z", metadata: { tags: ["tea"] } };
  assert.deepEqual(schema.parse(valid), valid);
  assert.equal(schema.safeParse({ title: "Tea", price: 1 }).success, true);
  for (const invalid of [
    { title: "Tea" },
    { title: "Tea", price: "12" },
    { title: "Tea", price: Infinity },
    { title: "Tea", price: 1, stock: 1.5 },
    { title: "Tea", price: 1, published: "yesterday" },
    { title: "Tea", price: 1, id: "x" },
    { title: "Tea", price: 1, metadata: { fn: () => 1 } },
  ]) assert.equal(schema.safeParse(invalid).success, false);
});
