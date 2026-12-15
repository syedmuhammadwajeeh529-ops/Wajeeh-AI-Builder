# AI provider setup

The initial release uses exactly one AI provider: Google Gemini. All provider requests are made by the Node.js + Express server. The API key is read from the server environment and is never sent to the browser.

## Google Gemini

1. Create a Gemini API key in Google AI Studio.
2. Add the key to the Node.js server environment as `GEMINI_API_KEY`.
3. Keep the configured model in `src/lib/ai/providers.js`; the server enforces that model and does not trust a model name supplied by the browser.

For local development, copy `.env.example` to `.env` and set:

```dotenv
GEMINI_API_KEY=your-gemini-key
```

For a deployed Node.js service, add `GEMINI_API_KEY` using the hosting provider's encrypted environment-variable or secret settings, then restart/redeploy the service.

## Security

- Never commit a real API key.
- Never place the key in a `VITE_*` variable, browser storage, frontend code, generated project files, or client requests.
- Do not log the key or return it from an API endpoint.
- The browser must not select arbitrary provider endpoints or override the configured model.

Additional providers are intentionally disabled until the single-provider generation workflow is stable and tested.
