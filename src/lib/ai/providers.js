// The provider catalog is the single source of truth for the AI layer.
// Hosted providers use the same OpenAI-compatible chat-completions transport.
export const PROVIDER_CATALOG = [
  {
    key: "gemini",
    name: "Google Gemini",
    category: "hosted",
    description: "Google Gemini through its OpenAI-compatible API. Uses your own Gemini API key.",
    models: ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-4-neon"],
    defaultModel: "gemini-4-hydrogen",
    requiresKey: true,
    apiKeyEnv: "GEMINI_API_KEY",
    requiresBaseUrl: false,
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
  },
  {
    key: "openrouter",
    name: "OpenRouter",
    category: "hosted",
    description: "Access many hosted models through one API. The openrouter/free route selects an eligible free model when available.",
    models: ["openrouter/free"],
    defaultModel: "openrouter/free",
    requiresKey: true,
    apiKeyEnv: "OPENROUTER_API_KEY",
    requiresBaseUrl: false,
    defaultBaseUrl: "https://openrouter.ai/api/v1",
  },
  {
    key: "openai-compatible",
    name: "Custom OpenAI-compatible endpoint",
    category: "openai_compatible",
    description: "Connect another OpenAI-compatible endpoint, such as a self-hosted gateway or local server.",
    models: [],
    defaultModel: "",
    requiresKey: true,
    apiKeyEnv: "CUSTOM_AI_API_KEY",
    requiresBaseUrl: true,
    defaultBaseUrl: "",
  },
  {
    key: "ollama",
    name: "Ollama (local)",
    category: "local",
    description: "Locally hosted open-source models served by Ollama on your own machine.",
    models: ["llama3.1", "qwen2.5-coder", "deepseek-coder-v2", "codellama"],
    defaultModel: "qwen2.5-coder",
    requiresKey: false,
    apiKeyEnv: "",
    requiresBaseUrl: true,
    defaultBaseUrl: "http://localhost:11434/v1",
  },
];

export const CATEGORY_LABELS = {
  hosted: "Hosted API",
  open_source: "Open source",
  local: "Local runtime",
  openai_compatible: "Custom endpoint",
};

export function getProvider(key) {
  return PROVIDER_CATALOG.find((provider) => provider.key === key) ?? PROVIDER_CATALOG[0];
}

export function providerNeedsConfig(provider) {
  return Boolean(provider?.requiresBaseUrl || provider?.requiresKey);
}
