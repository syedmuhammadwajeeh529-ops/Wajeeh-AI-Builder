# AI provider setup

AI generation runs through the application's server-side provider engine. Provider API keys are read from Cloudflare Worker secrets and are never sent to the browser.

## Google Gemini

1. Create a Gemini API key in Google AI Studio.
2. Add it to the Worker as the secret `GEMINI_API_KEY`.
3. Use the `gemini` provider in Workspace settings. The default model is `gemini-3.8-flash`.

## OpenRouter

1. Create an OpenRouter API key.
2. Add it to the Worker as the secret `OPENROUTER_API_KEY`.
3. Use the `openrouter` provider in Workspace settings. The default model is `openrouter/free`, which selects an eligible free model when one is available.

## Add secrets

For a deployed Cloudflare Worker, add each key as an encrypted Worker secret:

```bash
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put OPENROUTER_API_KEY
```

For local development, create a `.dev.vars` file in the repository root:

```dotenv
GEMINI_API_KEY="your-gemini-key"
OPENROUTER_API_KEY="your-openrouter-key"
```

The repository ignores `.dev.vars*`. Never commit real API keys, place them in `VITE_*` variables, or send them from the browser.

## Quota and availability

Gemini and OpenRouter have separate account-level rate limits and usage policies. OpenRouter's free-model route can select among eligible free models, but it does not guarantee uninterrupted service or unlimited requests. The next migration stage will evaluate a self-hosted routing layer with provider fallback.
