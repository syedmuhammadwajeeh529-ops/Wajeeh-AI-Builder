# Repository Guidance

## Project architecture

Wajeeh AI Builder is a Vite-powered React 19 single-page application with TanStack Router and a Node.js + Express 5 backend. MySQL 8 is the application's only database. The frontend is client-rendered; Express owns the HTTP API and serves the production frontend build.

Read `README.md` before making architectural changes.

## Platform boundaries

- Frontend pages and components live in `src/`; file-based route components live in `src/routes/`.
- Express routes and middleware live in `server/`.
- MySQL migrations live in `migrations/`.
- The AI engine is server-only and lives in `src/lib/ai/*.server.js`.
- Do not introduce TanStack Start server functions, Cloudflare Workers, D1, Wrangler, or a second database.
- Use JavaScript and JSX. Do not introduce TypeScript except generated files owned by framework tooling.

## Security and data

- Keep secrets in the Node.js server environment. Never expose API keys through `VITE_*` variables, browser responses, logs, or generated application files.
- Validate every Express request body with Zod. Authenticate private API routes and verify record ownership before accessing private data.
- Use MySQL through the existing database layer and migrations. Never add Base44 SDK/runtime dependencies.
- Project source code must remain viewable, copyable, and exportable on every plan.

## AI and generation

- The initial release supports exactly one AI provider: Google Gemini, using the server-side `GEMINI_API_KEY` environment variable and the model configured in `src/lib/ai/providers.js`.
- All AI calls must use the shared server-side `runCompletion()` engine.
- The workflow is plan, user review and approval, then file generation.
- Preserve the user's selected language, framework, database, and application type. Explain genuine incompatibilities rather than silently substituting technologies.
- Generate files in bounded batches, retry missing files, and fail visibly if any planned file is still missing. Never mark a partial project as generated.
- Do not introduce an arbitrary project file-count limit.
- Keep generated application preview execution isolated from the builder origin.

## Commands

```bash
npm install
npm run db:migrate
npm run dev
npm test
npm run lint
npm run build
```

Do not commit generated build output, local secrets, or dependency directories.
