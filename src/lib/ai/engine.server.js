import { selectProviders, isRetryableProviderError } from "./routing.server.js";
import { RESPONSE_FORMATS, finalizeResponse, resolveResponseFormat } from "./response.js";
import { shouldRetryWithoutResponseFormat } from "./transport.js";
import { getModelMetadata } from "./providers.js";

// Provider credentials are read only by the Node.js server and are never
// accepted from or returned to the browser.

const DEFAULT_PROVIDER_TIMEOUT_MS = 30_000;
const MAX_PROVIDER_TIMEOUT_MS = 120_000;

function getProviderTimeoutMs() {
  const configured = Number.parseInt(process.env.AI_PROVIDER_TIMEOUT_MS, 10);
  if (!Number.isSafeInteger(configured) || configured < 1) return DEFAULT_PROVIDER_TIMEOUT_MS;
  return Math.min(configured, MAX_PROVIDER_TIMEOUT_MS);
}

function createProviderTimeoutError(provider) {
  const error = new Error(provider.name + " timed out while waiting for a response.");
  error.code = "AI_PROVIDER_TIMEOUT";
  error.retryable = true;
  return error;
}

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
  const modelMetadata = getModelMetadata(provider.key, model || provider.defaultModel);
  const body = {
    model: model || provider.defaultModel || "default",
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
  if (modelMetadata.supportsTemperature !== false) body.temperature = 0.3;
  if (modelMetadata.defaultReasoningEffort) body.reasoning_effort = modelMetadata.defaultReasoningEffort;
  if (jsonMode && modelMetadata.supportsStructuredOutputs) {
    body.response_format = { type: "json_object" };
  }
  return body;
}

async function postChat({ provider, baseUrl, apiKey, body, signal }) {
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
      signal,
    });
  } catch (cause) {
    if (signal.aborted) throw createProviderTimeoutError(provider);
    const error = new Error("Could not reach " + provider.name + ".");
    error.retryable = true;
    error.cause = cause;
    throw error;
  }

  if (response.ok) return response;
  const detail = await safeText(response);
  if (signal.aborted) throw createProviderTimeoutError(provider);
  if (
    shouldRetryWithoutResponseFormat({
      status: response.status,
      detail,
      hasResponseFormat: Boolean(body.response_format),
    })
  ) {
    const fallback = { ...body };
    delete fallback.response_format;
    return postChat({ provider, baseUrl, apiKey, body: fallback, signal });
  }
  const error = new Error(provider.name + " returned HTTP " + response.status + ".");
  error.status = response.status;
  throw error;
}

async function readChatResponse(response, provider, requireUsage = false, signal) {
  let payload;
  try {
    payload = await response.json();
  } catch {
    if (signal?.aborted) throw createProviderTimeoutError(provider);
    throw new Error(provider.name + " returned a response that could not be read.");
  }
  const content = payload?.choices?.[0]?.message?.content;
  const text = typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((part) => (typeof part === "string" ? part : (part?.text ?? ""))).join("")
      : "";
  const usage = payload?.usage ?? payload?.usageMetadata ?? null;
  const inputTokens = Number(usage?.prompt_tokens ?? usage?.input_tokens ?? usage?.promptTokenCount);
  const rawOutputTokens = Number(usage?.completion_tokens ?? usage?.output_tokens ?? usage?.candidatesTokenCount);
  const reportedTotalTokens = Number(usage?.total_tokens ?? usage?.totalTokenCount);
  const outputTokens = provider.key === "gemini" && Number.isSafeInteger(reportedTotalTokens) &&
    reportedTotalTokens > inputTokens + rawOutputTokens
    ? rawOutputTokens + reportedTotalTokens - inputTokens - rawOutputTokens
    : rawOutputTokens;
  const totalTokens = Number.isSafeInteger(reportedTotalTokens) && reportedTotalTokens >= inputTokens + outputTokens
    ? reportedTotalTokens
    : inputTokens + outputTokens;
  const cachedInputTokens = Number(usage?.prompt_tokens_details?.cached_tokens ??
    usage?.input_tokens_details?.cached_tokens ?? usage?.cached_tokens ??
    usage?.cachedContentTokenCount ?? 0);
  const validUsage = Number.isSafeInteger(inputTokens) && inputTokens >= 0 &&
    Number.isSafeInteger(outputTokens) && outputTokens >= 0 &&
    Number.isSafeInteger(cachedInputTokens) && cachedInputTokens >= 0 && cachedInputTokens <= inputTokens;
  if (!validUsage && requireUsage) {
    const error = new Error(provider.name + " did not return billable input and output token usage. The response was not delivered so usage cannot be undercounted.");
    error.code = "AI_USAGE_METADATA_MISSING";
    error.status = 502;
    throw error;
  }
  return {
    text,
    usage: validUsage ? { inputTokens, outputTokens, cachedInputTokens, totalTokens } : null,
  };
}

function createGenerationCancelledError() {
  return Object.assign(new Error("Generation was paused by the user."), {
    status: 409,
    code: "AI_GENERATION_CANCELLED",
    retryable: false,
  });
}

async function invokeOpenAiCompatible({ provider, baseUrl, apiKey, model, prompt, system, schema, responseFormat, requireUsage, signal }) {
  const resolvedModel = model || provider.defaultModel;
  const body = buildChatBody({ provider, model: resolvedModel, prompt, system, schema, responseFormat });
  const timeoutSignal = AbortSignal.timeout(getProviderTimeoutMs());
  const requestSignal = signal ? AbortSignal.any([timeoutSignal, signal]) : timeoutSignal;
  try {
    const response = await postChat({
      provider,
      baseUrl: provider.defaultBaseUrl,
      apiKey,
      body,
      signal: requestSignal,
    });
    return {
      ...(await readChatResponse(response, provider, requireUsage, requestSignal)),
      providerKey: provider.key,
      model: resolvedModel,
    };
  } catch (error) {
    if (signal?.aborted) throw createGenerationCancelledError();
    throw error;
  }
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
  onUsage,
  userProviderCredentials = {},
  providerAllowlist,
  signal,
}) {
  const format = resolveResponseFormat(responseFormat);
  const credentials = userProviderCredentials && typeof userProviderCredentials === "object" ? userProviderCredentials : {};
  const candidates = selectProviders(providerKey, model, process.env, Object.keys(credentials), providerAllowlist);
  let lastError;
  for (const provider of candidates) {
    let result;
    try {
      result = await invokeOpenAiCompatible({
        provider, baseUrl, apiKey: credentials[provider.key] || readApiKey(provider),
        model: model || provider.defaultModel,
        prompt, system, schema, responseFormat: format,
        requireUsage: typeof onUsage === "function",
        signal,
      });
    } catch (error) {
      lastError = error;
      if (!isRetryableProviderError(error)) throw error;
      continue;
    }

    // Usage callbacks update billing/credit state, not provider availability.
    // Keep them outside the provider retry boundary to prevent duplicate charges.
    if (typeof onUsage === "function") {
      await onUsage({
        providerKey: result.providerKey,
        model: result.model,
        ...result.usage,
      });
    }
    return finalizeResponse(result.text, { responseFormat: format, schema });
  }
  throw lastError || new Error("No AI provider is available.");
}
