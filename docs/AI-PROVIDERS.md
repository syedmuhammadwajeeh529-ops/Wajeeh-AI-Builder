# AI provider setup

The server currently supports three hosted providers through one OpenAI-compatible chat-completions adapter: Google Gemini, OpenRouter, and OpenAI. Gemini is the default provider. OpenRouter and OpenAI are optional and are automatically skipped until their server-side API keys are configured.

All provider requests run through the Node.js + Express server. API keys are read from server environment variables and are never sent to the browser or stored in MySQL. The provider catalog allowlists each provider's model IDs and fixed API endpoint; a browser-supplied base URL cannot redirect server requests.

## Google Gemini

- Environment variable: `GEMINI_API_KEY`
- Default model: `gemini-3.8-flash`
- API endpoint: `https://generativelanguage.googleapis.com/v1beta/openai`

Create a key in Google AI Studio and set `GEMINI_API_KEY` on the Node.js server.

## OpenRouter

- Environment variable: `OPENROUTER_API_KEY`
- Default model: `openrouter/free`
- API endpoint: `https://openrouter.ai/api/v1`

Create an API key in OpenRouter and set `OPENROUTER_API_KEY` on the Node.js server. Requests include the application attribution headers required by the gateway.

## OpenAI

- Environment variable: `OPENAI_API_KEY`
- Default model: `gpt-4.1-mini`
- API endpoint: `https://api.openai.com/v1`

Create an API key in the OpenAI platform and set `OPENAI_API_KEY` on the Node.js server.

## Automatic provider routing

The default order is:

```dotenv
AI_PROVIDER_ORDER=gemini,openrouter,openai
```

Automatic routing skips providers whose environment keys are missing. It tries the remaining providers in the configured order for retryable network, timeout, rate-limit, and server errors. Authentication, invalid-request, billing, and usage-accounting errors do not trigger failover. An explicitly selected provider remains pinned and does not silently switch to another provider.

## Local development

Copy `.env.example` to `.env`. Set at least `GEMINI_API_KEY` for the default setup. Add optional provider keys only when you want those providers included in automatic routing or selected in provider settings.

For a deployed Node.js service, add each key using the hosting provider's encrypted environment-variable or secret settings, then restart/redeploy the service.


## Personal provider keys

Users can save their own Gemini, OpenRouter, or OpenAI API key in Settings → AI providers. A personal key takes precedence over the deployment-level environment key for that account. Removing the personal key returns that provider to the deployment-level key, if one is configured.

Before enabling personal keys, configure `PROVIDER_CREDENTIALS_ENCRYPTION_KEY` on the Node.js server. Generate a 32-byte key once:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

The server accepts a 32-byte base64 value or a 64-character hexadecimal value. It encrypts each API key with AES-256-GCM using a fresh 12-byte nonce and authenticated owner/provider context before writing it to MySQL. The database stores ciphertext, nonce, authentication tag, and key version. The API returns only whether a key is configured and its update time; it never returns the key or ciphertext.

Keep the encryption key in the hosting platform's secret manager, back it up securely, and keep it stable. Changing or losing it without first re-encrypting saved credentials makes those credentials unreadable. Server environment keys continue to work if personal credential storage is not configured.

## Models and pricing

The model allowlist and default IDs are defined in `src/lib/ai/providers.js`. Add a model there before selecting it in the UI. Token usage is read from the provider response and recorded by the server. Add or update token prices through the server-side `AI_TOKEN_PRICING_JSON` setting when a provider/model does not have built-in pricing.

## Security

- Never commit a real API key.
- Never place a key in a `VITE_*` variable, browser storage, frontend code, generated project files, or client requests.
- Do not log API keys or return them from an API endpoint.
- Keep the provider endpoint fixed in the server-side catalog. Do not accept arbitrary browser-supplied provider URLs.
- Provider API keys are deployment-level environment secrets today. Per-user encrypted provider credentials are a separate planned capability.
