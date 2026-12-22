import { selectProviders, isRetryableProviderError } from "./routing.server.js";
import { RESPONSE_FORMATS, finalizeResponse, resolveResponseFormat } from "./response.js";
import { shouldRetryWithoutResponseFormat } from "./transport.js";

// Provider credentials are read only by the Node.js server and are never
// accepted from or returned to the browser.

function assertBaseUrl(provider, url) {
  if (!url) {
    throw new Error(
      provider.name + " needs a base URL (for example " + (provider.defaultBaseUrl || "https://your-endpoint/v1") + ").",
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

/** Reads a provider-specific Node.js environment variable without exposing its value. */
function readApiKey(provider) {
  if (!provider.requiresKey) return undefined;
  const secretName = provider.apiKeyEnv;
  const apiKey = secretName ? process.env[secretName] : undefined;
  if (!apiKey) {
    throw new Error(
      provider.name + " needs an API key. Add the " + (secretName || "provider API key") + " environment variable to the Node.js server.",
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

function buildChatBody({ provider, model, prompt, system, schema, responseFormat }) {
  const jsonMode = responseFormat === RESPONSE_FORMATS.JSON;
  const body = {
    model: model || provider.defaultModel || "default",
    temperature: 0.3,
    messages: [
      ...(system ? [{ role: "system", content: system }] : []),
      {
        role: "user",
        content: jsonMode && schema
          ? prompt + "\n\nRespond with JSON matching this schema:\n" + JSON.stringify(schema)
          : prompt,
      },
    ],
  };
  if (jsonMode) body.response_format = { type: "json_object" };
  return body;
}

async function postChat({ provider, baseUrl, apiKey, body }) {
  const resolvedBase = assertBaseUrl(provider, baseUrl || provider.defaultBaseUrl);
  let response;
  try {
    response = await fetch(resolvedBase + "/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: "Bearer " + apiKey } : {}),
        ...(provider.key === "openrouter"
          ? {
              "HTTP-Referer": "https://builder.wajeehcode.com",
              "X-Title": "Wajeeh AI Builder",
            }
          : {}),
      },
      body: JSON.stringify(body),
    });
  } catch {
    const error = new Error("Could not reach " + provider.name + ".");
    error.retryable = true;
    throw error;
  }

  if (response.ok) return response;
  const detail = await safeText(response);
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
  const error = new Error(provider.name + " returned HTTP " + response.status + ".");
  error.status = response.status;
  throw error;
}

async function readChatContent(response, provider) {
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(provider.name + " returned a response that could not be read.");
  }
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part === "string" ? part : (part?.text ?? ""))).join("");
  }
  return "";
}

async function invokeOpenAiCompatible({ provider, baseUrl, model, prompt, system, schema, responseFormat }) {
  const apiKey = readApiKey(provider);
  const body = buildChatBody({ provider, model, prompt, system, schema, responseFormat });
  const response = await postChat({ provider, baseUrl: baseUrl || provider.defaultBaseUrl, apiKey, body });
  return readChatContent(response, provider);
}

/** Single server-side entry point for every model call. */
export async function runCompletion({
  providerKey,
  model,
  baseUrl,
  prompt,
  system,
  responseFormat,
  schema,
}) {
  const format = resolveResponseFormat(responseFormat);
  const candidates = selectProviders(providerKey, model);
  let lastError;
  for (const provider of candidates) {
    try {
      const raw = await invokeOpenAiCompatible({
        provider, baseUrl, model: model || provider.defaultModel,
        prompt, system, schema, responseFormat: format,
      });
      return finalizeResponse(raw, { responseFormat: format, schema });
    } catch (error) {
      lastError = error;
      if (!isRetryableProviderError(error)) throw error;
    }
  }
  throw lastError || new Error("No AI provider is available.");
}
