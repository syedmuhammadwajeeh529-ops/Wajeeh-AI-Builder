import { env } from "cloudflare:workers";
import { getProvider } from "@/lib/ai/providers";
import { RESPONSE_FORMATS, finalizeResponse, resolveResponseFormat } from "@/lib/ai/response";
import { shouldRetryWithoutResponseFormat } from "@/lib/ai/transport";

// All model requests stay on the server. Provider keys are Cloudflare Worker
// secrets and are never accepted from, stored in, or returned to the browser.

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

/** Reads a provider-specific Cloudflare Worker secret without exposing its value. */
function readApiKey(provider) {
  if (!provider.requiresKey) return undefined;
  const secretName = provider.apiKeyEnv;
  const apiKey = secretName ? env[secretName] : undefined;
  if (!apiKey) {
    throw new Error(
      provider.name + " needs an API key. Add the " + (secretName || "provider API key") + " secret to the Cloudflare Worker.",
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
    throw new Error("Could not reach " + provider.name + ". Check the base URL and that the endpoint is online.");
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
  throw new Error(provider.name + " returned " + response.status + ": " + (detail.slice(0, 300) || "no details"));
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
  const response = await postChat({ provider, baseUrl, apiKey, body });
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
  const provider = getProvider(providerKey);
  const raw = await invokeOpenAiCompatible({
    provider,
    baseUrl,
    model,
    prompt,
    system,
    schema,
    responseFormat: format,
  });
  return finalizeResponse(raw, { responseFormat: format, schema });
}
