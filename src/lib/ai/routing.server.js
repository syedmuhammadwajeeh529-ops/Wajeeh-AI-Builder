import { getProvider, PROVIDER_CATALOG } from "./providers.js";

// Explicit selections are pinned. Automatic routing uses deployment credentials
// and owner-scoped credentials in the operator's configured order.
export function selectProviders(providerKey, model, env = process.env, userCredentialKeys = [], providerAllowlist) {
  if (providerKey && providerKey !== "auto") {
    const provider = getProvider(providerKey);
    if (model && !provider.models.includes(model)) throw new Error("Unsupported model for this provider.");
    if (providerAllowlist && !providerAllowlist.includes(provider.key)) {
      throw Object.assign(new Error("Token pricing is not configured for this provider/model."), { code: "AI_TOKEN_PRICING_UNAVAILABLE" });
    }
    return [provider];
  }
  if (model) throw new Error("Select a provider when specifying a model.");
  const keys = (env.AI_PROVIDER_ORDER || "gemini,openrouter,openai")
    .split(",").map((key) => key.trim()).filter(Boolean);
  const candidates = [...new Set(keys)].map((key) => getProvider(key))
    .filter((provider) => !provider.requiresKey || Boolean(env[provider.apiKeyEnv]?.trim()) || userCredentialKeys.includes(provider.key))
    .filter((provider) => !providerAllowlist || providerAllowlist.includes(provider.key));
  if (!candidates.length) {
    if (providerAllowlist) {
      throw Object.assign(new Error("No configured AI provider has token pricing configured for the selected model."), { code: "AI_TOKEN_PRICING_UNAVAILABLE" });
    }
    throw new Error("No AI provider is configured.");
  }
  return candidates;
}

export function isRetryableProviderError(error) {
  if ([
    "AI_USAGE_METADATA_MISSING",
    "AI_TOKEN_PRICING_UNAVAILABLE",
    "AI_TOKEN_PRICING_INVALID",
    "MESSAGE_CREDIT_VALUE_INVALID",
    "INVALID_AI_USAGE",
    "AI_PROVIDER_AUTHENTICATION_FAILED",
    "AI_PROVIDER_INVALID_REQUEST",
    "AI_BILLING_ERROR",
    "AI_CREDIT_LIMIT_EXCEEDED",
  ].includes(error?.code)) return false;
  // An explicit opt-out is authoritative, even if an upstream also supplied
  // a status that would normally be considered transient.
  if (error?.retryable === false) return false;
  if (Number.isInteger(error?.status)) {
    return error.status === 408 || error.status === 429 ||
      (error.status >= 500 && error.status <= 599);
  }
  // Network failures have no HTTP status and are tagged by the transport.
  return error?.retryable === true;
}
