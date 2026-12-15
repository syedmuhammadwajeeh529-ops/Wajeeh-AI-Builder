// The provider catalog is the single source of truth for the AI layer.
// The initial release intentionally supports one provider: Google Gemini.
export const PROVIDER_CATALOG = [
  {
    key: "gemini",
    name: "Google Gemini",
    category: "hosted",
    description: "Google Gemini 3.8 Flash through its OpenAI-compatible API. Uses your own Gemini API key.",
    models: ["gemini-3.8-flash"],
    defaultModel: "gemini-3.8-flash",
    requiresKey: true,
    apiKeyEnv: "GEMINI_API_KEY",
    requiresBaseUrl: false,
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
  },
];

export const CATEGORY_LABELS = {
  hosted: "Hosted API",
};

export function getProvider(key) {
  return PROVIDER_CATALOG.find((provider) => provider.key === key) ?? PROVIDER_CATALOG[0];
}

export function providerNeedsConfig(provider) {
  return Boolean(provider?.requiresBaseUrl || provider?.requiresKey);
}
