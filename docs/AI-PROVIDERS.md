# AI provider setup

The Node.js server supports Google Gemini, OpenAI, and OpenRouter through an OpenAI-compatible Chat Completions adapter. Gemini is the default provider. The server owns provider routing, credential resolution, model allowlisting, request parameters, usage accounting, and provider failover.

Provider credentials can come from deployment-level environment variables or encrypted per-user credentials. A user's saved key takes precedence for that account only. Credentials are never returned to the browser.

## Google Gemini

- Environment variable: `GEMINI_API_KEY`
- Default model: `gemini-helium`
- API endpoint: `https://generativelanguage.googleapis.com/v1beta/openai`

Supported model IDs:

- `gemini-helium`
- `gemini-4-carbon`
- `gemini-4-neon`
- `gemini-4-hydrogen`
- `gemini-3.8-flash`
- `gemini-3.5-flash`
- `gemini-3.5-flash-lite`
- `gemini-3.1-flash-lite`

Create a key in Google AI Studio and set `GEMINI_API_KEY` on the Node.js server, or save a personal key in Settings → AI providers.

Gemini 4 Neon and Carbon require an eligible paid API entitlement; they are not available on the Gemini Developer API free tier. Gemini Helium and Hydrogen are available on free and paid API tiers, subject to their current quotas.

## OpenAI

- Environment variable: `OPENAI_API_KEY`
- Default model: `gpt-4.1-mini`
- API endpoint: `https://api.openai.com/v1`

Supported model IDs:

- `gpt-6.3-astra`
- `gpt-6.2-sol`
- `gpt-6.1-terra`
- `gpt-6-luna`
- `gpt-4.1-mini` (retained for existing configurations)

Create a key in the OpenAI platform and set `OPENAI_API_KEY` on the Node.js server, or save a personal key in Settings → AI providers.

## OpenRouter

- Environment variable: `OPENROUTER_API_KEY`
- Default model: `openrouter/free`
- API endpoint: `https://openrouter.ai/api/v1`

The free router dynamically chooses an available model. Because the selected upstream model and its price can change, no fixed token price is assumed for this route. Configure `AI_TOKEN_PRICING_JSON` for `openrouter/free` before using it with message-credit billing.

Create an API key in OpenRouter and set `OPENROUTER_API_KEY` on the Node.js server, or save a personal key in Settings → AI providers. Requests include the gateway attribution headers.

## Model capability metadata

The shared catalog in `src/lib/ai/providers.js` records each model's context window, maximum output tokens, model-supported input/output modalities, structured-output and function-calling support, temperature support, default reasoning effort, and built-in pricing where available.

The builder currently sends **text input only**. A model's image, audio, or video capability does not mean those inputs are already supported by the builder UI or generation pipeline. The catalog keeps model capabilities separate from the modalities currently implemented by the builder. The current Chat Completions adapter also uses the standard per-request output limits; Gemini's optional long-decode mode up to the full unified context window is not yet implemented.

The provider settings screen shows the selected model's context/output limits and capability summary. The server applies model-specific request parameters. For example, reasoning models receive their configured `reasoning_effort`; models that do not support sampling temperature do not receive a `temperature` parameter.

## Token pricing and message credits

Built-in prices are USD per million tokens for the standard endpoint. The current catalog includes:

| Model | Input | Cached input | Output |
|---|---:|---:|---:|
| Gemini 4 Carbon | $4.00 | $0.20 | $20.00 |
| Gemini 4 Neon | $3.00 | $0.15 | $15.00 |
| Gemini 4 Hydrogen | $1.50 | $0.075 | $7.50 |
| Gemini Helium | $1.50 | $0.075 | $7.50 |
| Gemini 3.8 Flash through 31-12-2026 | $0.75 | $0.075 | $3.75 |
| Gemini 3.8 Flash from 01-01-2027 | $1.50 | $0.15 | $7.50 |
| Gemini 3.5 Flash | $1.50 | $0.15 | $9.00 |
| Gemini 3.5 Flash-Lite | $0.30 | $0.03 | $2.50 |
| Gemini 3.1 Flash-Lite | $0.25 | $0.025 | $1.50 |
| GPT-6.3 Astra | $8.00 | $0.40 | $40.00 |
| GPT-6.2 Sol | $2.00 | $0.10 | $10.00 |
| GPT-6.1 Terra | $1.00 | $0.05 | $5.00 |
| GPT-6 Luna | $0.10 | $0.01 | $0.50 |
| GPT-4.1 mini | $0.40 | $0.10 | $1.60 |

All four GPT-6 models use a long-context tier when input exceeds 272,000 tokens. The long rates per million tokens are: GPT-6.3 Astra $16.00 input / $0.80 cached input / $60.00 output; GPT-6.2 Sol $4.00 / $0.20 / $15.00; GPT-6.1 Terra $2.00 / $0.10 / $7.50; and GPT-6 Luna $0.20 / $0.02 / $0.75. The pricing resolver applies the model's long tier to the entire request once the threshold is crossed.

These standard paid-tier rates are used for the builder's internal message-credit meter even when a provider may offer free-tier inference; they are a conservative usage reference, not a copy of the user's upstream invoice. Actual upstream billing and free-tier eligibility remain controlled by the provider.

The model catalog supplies default prices. Operators can override or add rates with the server-only `AI_TOKEN_PRICING_JSON` variable, keyed by provider and model. Overrides take precedence over built-in rates. If a model has no built-in price and no valid override, billing rejects the request rather than treating the model as free. A deliberate zero-rate override is accepted and produces zero token-cost credits, so do not use zero rates when that provider should consume the builder's daily/monthly credit allowance.

Generation estimates and actual usage metering use the same pricing resolver. Usage accounting includes additional completion/thinking tokens whenever a provider's reported total token count exceeds its prompt and completion token counts.

Official pricing and model references:
- [OpenAI models](https://platform.openai.com/docs/models) · [OpenAI pricing](https://platform.openai.com/docs/pricing)
- [Gemini models](https://ai.google.dev/gemini-api/docs/models) · [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing)
- [OpenRouter model catalog](https://openrouter.ai/models)

## Automatic provider routing

The default order is:

```dotenv
AI_PROVIDER_ORDER=gemini,openrouter,openai
```

Automatic routing skips providers without a deployment key or personal key, and skips models without valid token pricing. For example, OpenRouter's dynamic free router is excluded until an operator configures its price. It tries the remaining providers in configured order for retryable network, timeout, rate-limit, and server errors. Authentication, invalid-request, billing, and usage-accounting errors do not trigger failover. An explicitly selected provider remains pinned and does not silently switch to another provider.

## Personal provider keys

Users can save their own Gemini, OpenRouter, or OpenAI API key in Settings → AI providers. A personal key takes precedence over the deployment-level environment key for that account. Removing the personal key returns that provider to the deployment-level key, if one is configured.

Before enabling personal keys, configure `PROVIDER_CREDENTIALS_ENCRYPTION_KEY` on the Node.js server. Generate a 32-byte key once:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

The server accepts a 32-byte base64 value or a 64-character hexadecimal value. It encrypts each API key with AES-256-GCM using a fresh 12-byte nonce and authenticated owner/provider context before writing it to MySQL. The database stores ciphertext, nonce, authentication tag, and key version. The API returns only whether a key is configured and its update time; it never returns the key or ciphertext.

Keep the encryption key in the hosting platform's secret manager, back it up securely, and keep it stable. Changing or losing it without first re-encrypting saved credentials makes those credentials unreadable. Deployment-level environment keys continue to work if personal credential storage is not configured.

## Local development

Copy `.env.example` to `.env`. Set at least `GEMINI_API_KEY` for the default setup. Configure `PROVIDER_CREDENTIALS_ENCRYPTION_KEY` if you want to test personal provider keys locally. Add optional provider keys only when you want those providers included in automatic routing or selected in provider settings.

For a deployed Node.js service, add each key using the hosting provider's encrypted environment-variable or secret settings, then restart/redeploy the service.

## Security

- Never commit a real API key.
- Never place a key in a `VITE_*` variable, browser storage, frontend code, generated project files, or client requests.
- Never log API keys or return them from an API endpoint.
- Personal keys are encrypted before database writes and are decrypted only inside the Node.js server for the owning account.
- Keep provider endpoints fixed in the server-side catalog. Do not accept arbitrary browser-supplied provider URLs.
- Treat `AI_TOKEN_PRICING_JSON` and `PROVIDER_CREDENTIALS_ENCRYPTION_KEY` as server secrets.
