// Public provider metadata. Credentials are read only by the server.
export const PROVIDER_CATALOG = [
  {
    key: "gemini", name: "Google Gemini", category: "hosted",
    description: "Google Gemini through its OpenAI-compatible API.",
    models: ["gemini-3.8-flash"], defaultModel: "gemini-3.8-flash",
    requiresKey: true, apiKeyEnv: "GEMINI_API_KEY", requiresBaseUrl: false,
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
  },
  {
    key: "openrouter", name: "OpenRouter", category: "hosted",
    description: "OpenRouter's OpenAI-compatible model gateway.",
    models: ["openrouter/free"], defaultModel: "openrouter/free",
    requiresKey: true, apiKeyEnv: "OPENROUTER_API_KEY", requiresBaseUrl: false,
    defaultBaseUrl: "https://openrouter.ai/api/v1",
  },
  {
    key: "openai", name: "OpenAI", category: "hosted",
    description: "OpenAI's chat completions API.",
    models: ["gpt-4.1-mini"], defaultModel: "gpt-4.1-mini",
    requiresKey: true, apiKeyEnv: "OPENAI_API_KEY", requiresBaseUrl: false,
    defaultBaseUrl: "https://api.openai.com/v1",
  },
];

export const CATEGORY_LABELS = { hosted: "Hosted API" };

export function getProvider(key) {
  if (!key) return PROVIDER_CATALOG[0];
  const provider = PROVIDER_CATALOG.find((entry) => entry.key === key);
  if (!provider) throw new Error("Unknown AI provider.");
  return provider;
}

export function providerNeedsConfig(provider) {
  return Boolean(provider?.requiresBaseUrl || provider?.requiresKey);
}
