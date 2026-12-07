// The provider catalog is the single source of truth for the AI layer's shape.
// Adding a provider here (plus an adapter in src/lib/ai/engine.server.js) is all
// that a new backend needs — no call site in the app changes.
export const PROVIDER_CATALOG = [
  {
    key: "base44",
    name: "Base44 Engine",
    category: "builtin",
    description: "Built-in multi-model gateway. Works out of the box, no API key required.",
    models: ["automatic", "claude-sonnet-5", "gemini_3_flash", "gpt_5_mini"],
    defaultModel: "automatic",
    requiresKey: false,
    requiresBaseUrl: false,
  },
  {
    key: "openai-compatible",
    name: "OpenAI-compatible endpoint",
    category: "openai_compatible",
    description: "Any /v1/chat/completions endpoint: OpenRouter, Groq, Together, vLLM, LM Studio, a custom gateway.",
    models: [],
    defaultModel: "",
    requiresKey: true,
    requiresBaseUrl: true,
    defaultBaseUrl: "https://openrouter.ai/api/v1",
  },
  {
    key: "ollama",
    name: "Ollama (local)",
    category: "local",
    description: "Locally hosted open-source models served by Ollama on your own machine.",
    models: ["llama3.1", "qwen2.5-coder", "deepseek-coder-v2", "codellama"],
    defaultModel: "qwen2.5-coder",
    requiresKey: false,
    requiresBaseUrl: true,
    defaultBaseUrl: "http://localhost:11434/v1",
  },
  {
    key: "huggingface",
    name: "Hugging Face Inference",
    category: "hosted",
    description: "Hosted open-source inference endpoints with a free tier.",
    models: [],
    defaultModel: "",
    requiresKey: true,
    requiresBaseUrl: true,
    defaultBaseUrl: "https://api-inference.huggingface.co/v1",
  },
];

export const CATEGORY_LABELS = {
  builtin: "Built-in",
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