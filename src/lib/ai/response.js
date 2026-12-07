// Response handling for the AI engine. Two modes, one implementation shared by
// every provider adapter:
//
//   "json" (default) — structured data: plans, file manifests, change sets,
//                      metadata, tool-style calls. Parsed, then validated.
//   "text"           — source code, documentation and explanations for any
//                      language. Returned untouched, never parsed as JSON.
//
// Nothing here talks to a provider or reads a secret, so this module is pure and
// reusable. Language and framework never appear: the content is whatever the
// project configuration and prompt asked for.

export const RESPONSE_FORMATS = {
  JSON: "json",
  TEXT: "text",
};

const SUPPORTED_FORMATS = Object.values(RESPONSE_FORMATS);

/**
 * Normalises the requested format. Missing values fall back to "json" so every
 * existing call keeps working unchanged.
 */
export function resolveResponseFormat(responseFormat) {
  if (responseFormat === undefined || responseFormat === null || responseFormat === "") {
    return RESPONSE_FORMATS.JSON;
  }
  const format = String(responseFormat).trim().toLowerCase();
  if (!SUPPORTED_FORMATS.includes(format)) {
    throw new Error(`Unsupported AI response format "${responseFormat}". Use "json" or "text".`);
  }
  return format;
}

export function isEmptyResponse(value) {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.trim().length === 0;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === "object") return Object.keys(value).length === 0;
  return false;
}

// ---------------------------------------------------------------------------
// Mode A — structured JSON
// ---------------------------------------------------------------------------

/**
 * Reads JSON from a model answer. Tolerates a fenced block or prose wrapped
 * around the object, then falls back to the first object/array it can find.
 * Throws a clear, secret-free error when nothing parses.
 */
export function parseJson(value) {
  if (value && typeof value === "object") return value;
  if (typeof value !== "string") {
    throw new Error("The AI provider returned a response that could not be read.");
  }

  const text = value.trim();
  if (!text) throw new Error("The AI provider returned an empty response. Try again.");

  const unfenced = text.replace(/^```[a-z0-9_-]*\s*/i, "").replace(/\s*```$/i, "").trim();

  const candidates = [unfenced];
  const objectStart = unfenced.indexOf("{");
  const objectEnd = unfenced.lastIndexOf("}");
  if (objectStart >= 0 && objectEnd > objectStart) candidates.push(unfenced.slice(objectStart, objectEnd + 1));
  const arrayStart = unfenced.indexOf("[");
  const arrayEnd = unfenced.lastIndexOf("]");
  if (arrayStart >= 0 && arrayEnd > arrayStart) candidates.push(unfenced.slice(arrayStart, arrayEnd + 1));

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Try the next candidate.
    }
  }

  throw new Error("The AI provider did not return valid JSON. Try again, or switch to another provider.");
}

const MAX_VALIDATION_DEPTH = 12;

function valueType(value) {
  if (Array.isArray(value)) return "array";
  if (value === null) return "null";
  return typeof value;
}

function matchesType(value, expected) {
  if (Array.isArray(expected)) return expected.some((entry) => matchesType(value, entry));
  switch (expected) {
    case "object":
      return valueType(value) === "object";
    case "array":
      return Array.isArray(value);
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "string":
      return typeof value === "string";
    case "boolean":
      return typeof value === "boolean";
    case "null":
      return value === null;
    default:
      // Schema keywords we do not enforce are ignored rather than rejected.
      return true;
  }
}

function validateNode(value, schema, path, depth) {
  if (!schema || typeof schema !== "object" || depth > MAX_VALIDATION_DEPTH) return;
  // A null value counts as "not supplied": the call site applies its own default.
  if (value === null || value === undefined) return;

  if (schema.type && !matchesType(value, schema.type)) {
    const expected = Array.isArray(schema.type) ? schema.type.join(" or ") : schema.type;
    throw new Error(`The AI provider's JSON does not match the schema: ${path} must be ${expected}.`);
  }

  if (Array.isArray(value)) {
    if (schema.items) {
      value.forEach((item, index) => validateNode(item, schema.items, `${path}[${index}]`, depth + 1));
    }
    return;
  }

  if (valueType(value) !== "object") return;

  const required = Array.isArray(schema.required) ? schema.required : [];
  const missing = required.filter((key) => value[key] === undefined);
  if (missing.length) {
    throw new Error(
      `The AI provider's JSON is missing required fields: ${missing.map((key) => `${path}.${key}`).join(", ")}.`,
    );
  }

  const properties = schema.properties && typeof schema.properties === "object" ? schema.properties : {};
  for (const [key, childSchema] of Object.entries(properties)) {
    if (value[key] === undefined) continue;
    validateNode(value[key], childSchema, `${path}.${key}`, depth + 1);
  }
}

/**
 * Enforces the supplied schema at every level: property types, required fields
 * and array items, with errors that name the JSON path. Nulls are treated as
 * absent so the tolerant call sites keep their own defaults. Errors never
 * contain model output or credentials.
 */
export function validateJson(value, schema) {
  if (!schema || typeof schema !== "object") return value;
  if (value === null || value === undefined) {
    throw new Error("The AI provider returned an empty JSON response. Try again.");
  }
  validateNode(value, schema, "$", 0);
  return value;
}

// ---------------------------------------------------------------------------
// Mode B — text and code
// ---------------------------------------------------------------------------

/**
 * Returns the model's answer as text, exactly as received: line breaks,
 * indentation and Markdown fences are preserved. An object answer (a provider
 * that structured it anyway) is serialised rather than dropped.
 */
export function readText(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object") return JSON.stringify(value, null, 2);
  return String(value);
}

// ---------------------------------------------------------------------------
// Shared entry
// ---------------------------------------------------------------------------

/**
 * Turns a raw provider answer into the shape the caller asked for.
 * @param {unknown} raw            what the adapter received from the provider
 * @param {object}  options
 * @param {string}  [options.responseFormat] "json" (default) or "text"
 * @param {object}  [options.schema]         JSON schema used in json mode
 */
export function finalizeResponse(raw, { responseFormat, schema } = {}) {
  const format = resolveResponseFormat(responseFormat);

  if (isEmptyResponse(raw)) {
    throw new Error("The AI provider returned an empty response. Try again.");
  }

  if (format === RESPONSE_FORMATS.TEXT) {
    return readText(raw);
  }

  const parsed = parseJson(raw);
  return validateJson(parsed, schema);
}