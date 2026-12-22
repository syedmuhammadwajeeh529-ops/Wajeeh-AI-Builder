import { z } from "zod";

// Project entity definitions are portable JSON, independent of storage.
const identifier = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/, "Use a letter followed by letters, numbers or underscores");
const reserved = new Set(["id", "created_date", "updated_date", "created_by_id", "project_id", "constructor", "prototype", "__proto__"]);
const fieldName = identifier.refine((name) => !reserved.has(name), "Reserved field name");
const types = ["string", "number", "integer", "boolean", "datetime", "json"];
const fieldDefinition = z.object({
  type: z.enum(types),
  required: z.boolean().default(false),
  description: z.string().max(500).optional(),
}).strict();

export const entityDefinitionSchema = z.object({
  name: identifier,
  description: z.string().max(500).optional(),
  fields: z.record(fieldName, fieldDefinition),
}).strict().superRefine((definition, ctx) => {
  if (Object.keys(definition.fields).length === 0) {
    ctx.addIssue({ code: "custom", path: ["fields"], message: "At least one field is required" });
  }
  const names = new Set();
  for (const name of Object.keys(definition.fields)) {
    const normalized = name.toLowerCase();
    if (names.has(normalized)) ctx.addIssue({ code: "custom", path: ["fields", name], message: "Duplicate field name" });
    names.add(normalized);
  }
});

export function validateEntityDefinition(input) {
  return entityDefinitionSchema.parse(input);
}

// Build a strict validator for user-supplied record data. System fields are
// managed by the platform, not accepted as user-defined fields.
export function createEntityRecordSchema(input) {
  const definition = validateEntityDefinition(input);
  const validators = {
    string: z.string(),
    number: z.number().finite(),
    integer: z.number().int(),
    boolean: z.boolean(),
    datetime: z.iso.datetime({ offset: true }),
    json: z.json(),
  };
  const shape = Object.create(null);
  for (const [name, field] of Object.entries(definition.fields)) {
    const validator = validators[field.type];
    shape[name] = field.required ? validator : validator.optional();
  }
  return z.object(shape).strict();
}
