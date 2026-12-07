import { secrets } from "base44:runtime";
import { getProvider } from "@/lib/ai/providers";
import { RESPONSE_FORMATS, finalizeResponse, resolveResponseFormat } from "@/lib/ai/response";
import { shouldRetryWithoutResponseFormat } from "@/lib/ai/transport";

// ---------------------------------------------------------------------------
// The provider layer. Every AI operation in the app goes through runCompletion;
// no route, component or other module talks to a model directly. Adding a
// provider means adding an adapter branch here — nothing else changes.
//
// Two response formats are supported:
//   "json" (default) — structured data: architecture, file manifests, change
//                      sets, metadata. Parsed and validated.
//   "text"           — source code, documentation and explanations in any
//                      language, returned untouched.
//
// Both adapters only transport the answer; parsing, validation and text
// handling live in ./response.js, so the two modes never duplicate logic and a
// text response is never parsed as JSON.
// ---------------------------------------------------------------------------

const API_KEY_SECRET = "EXTERNAL_AI_API_KEY";

function assertBaseUrl(provider, url) {
  if (!url) {
    throw new Error(
      `${provider.name} needs a base URL (for example ${provider.defaultBaseUrl || "https://your-endpoint/v1"}).`,
    );
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("The provider base URL is not a valid URL.");
  }
  const local = ["localhost", "127.0.0.1", "0.0.0.0"].includes(parsed.hostname);
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && local)) {
    throw new Error("Provider base URLs must use https (http is only allowed for localhost).");
  }
  return parsed.toString().replace(/\/$/, "");
}

/** Reads the backend secret by name. The value never appears in an error. */
function readApiKey(provider) {
  if (!provider.requiresKey) return undefined;
  const apiKey = secrets.get(API_KEY_SECRET);
  if (!apiKey) {
    throw new Error(
      `${provider.name} needs an API key. Add it to the app's backend secret ${API_KEY_SECRET}, then retry.`,
    );
  }
  return apiKey;
}

async function safeText(response) {
  try {
    return await response.text();
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------------------
// Built-in adapter (Base44 engine)
// ---------------------------------------------------------------------------

async function invokeBuiltin({ sdk, model, prompt, system, schema, responseFormat }) {
  const request = {
    prompt: system ? `${system}\n\n${prompt}` : prompt,
    model: model || "automatic",
  };
  // response_json_schema is a structured-output parameter: JSON mode only.
  if (responseFormat === RESPONSE_FORMATS.JSON && schema) {
    request.response_json_schema = schema;
  }
  // Returns a dict in JSON mode, a string in text mode.
  return sdk.asServiceRole.integrations.Core.InvokeLLM(request);
}

// ---------------------------------------------------------------------------
// OpenAI-compatible adapter
// ---------------------------------------------------------------------------

function buildChatBody({ provider, model, prompt, system, schema, responseFormat }) {
  const jsonMode = responseFormat === RESPONSE_FORMATS.JSON;

  const body = {
    model: model || provider.defaultModel || "default",
    temperature: 0.3,
    messages: [
      ...(system ? [{ role: "system", content: system }] : []),
      {
        role: "user",
        content: jsonMode && schema ? `${prompt}\n\nRespond with JSON matching this schema:\n${JSON.stringify(schema)}` : prompt,
      },
    ],
  };

  // Native structured output: JSON mode only.
  if (jsonMode) body.response_format = { type: "json_object" };

  return body;
}

async function postChat({ provider, baseUrl, apiKey, body }) {
  const resolvedBase = assertBaseUrl(provider, baseUrl || provider.defaultBaseUrl);

  let response;
  try {
    response = await fetch(`${resolvedBase}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify(body),
    });
  } catch {
    // The key and request body are never echoed back to the caller.
    throw new Error(`Could not reach ${provider.name}. Check the base URL and that the endpoint is online.`);
  }

  if (response.ok) return response;

  const detail = await safeText(response);

  // Some OpenAI-compatible servers do not implement response_format. Retry once
  // without it so JSON mode still works there — the schema is already in the prompt.
  if (
    shouldRetryWithoutResponseFormat({
      status: response.status,
      detail,
      hasResponseFormat: Boolean(body.response_format),
    })
  ) {
    const fallback = { ...body };
    delete fallback.response_format;
    return postChat({ provider, baseUrl, apiKey, body: fallback });
  }

  throw new Error(`${provider.name} returned ${response.status}: ${detail.slice(0, 300) || "no details"}`);
}

async function readChatContent(response, provider) {
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`${provider.name} returned a response that could not be read.`);
  }

  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  // Gateways that split the message into parts.
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part === "string" ? part : (part?.text ?? ""))).join("");
  }
  return "";
}

async function invokeOpenAiCompatible({ provider, baseUrl, model, prompt, system, schema, responseFormat }) {
  const apiKey = readApiKey(provider);
  const body = buildChatBody({ provider, model, prompt, system, schema, responseFormat });
  const response = await postChat({ provider, baseUrl, apiKey, body });
  return readChatContent(response, provider);
}

// ---------------------------------------------------------------------------
// Single entry point for every model call
// ---------------------------------------------------------------------------

/**
 * @param {object}  args
 * @param {object}  args.sdk              Base44 SDK from the request context
 * @param {string}  [args.providerKey]    catalog key of the selected provider
 * @param {string}  [args.model]
 * @param {string}  [args.baseUrl]
 * @param {string}  args.prompt
 * @param {string}  [args.system]
 * @param {"json"|"text"} [args.responseFormat] defaults to "json"
 * @param {object}  [args.schema]         JSON schema the response must follow (json mode)
 * @returns {Promise<object|string>} parsed JSON, or the untouched text answer
 */
export async function runCompletion({
  sdk,
  providerKey,
  model,
  baseUrl,
  prompt,
  system,
  responseFormat,
  schema,
}) {
  // Rejects an unsupported format before any provider call is made.
  const format = resolveResponseFormat(responseFormat);
  const provider = getProvider(providerKey);

  const raw =
    provider.category === "builtin"
      ? await invokeBuiltin({ sdk, model, prompt, system, schema, responseFormat: format })
      : await invokeOpenAiCompatible({ provider, baseUrl, model, prompt, system, schema, responseFormat: format });

  return finalizeResponse(raw, { responseFormat: format, schema });
}