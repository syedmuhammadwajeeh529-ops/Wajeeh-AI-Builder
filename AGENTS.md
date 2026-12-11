# Repository Guidance

## Project
Wajeeh AI Builder is a React 19 single-page application built with Vite and TanStack Router. Its first-party API is a Node.js + Express 5 server, and MySQL 8 is the only application database.

Read `README.md` before making architectural changes.

## Platform
Authentication, sessions, authorization, application data, and AI request routing are implemented by this repository's own Express backend and MySQL database. Do not add Base44 runtime dependencies, SDKs, APIs, authentication, data storage, or platform services. Do not add Cloudflare Workers, D1, Wrangler, or Cloudflare-specific runtime dependencies.

## Key conventions
- Use JavaScript and JSX. Do not introduce TypeScript unless explicitly requested.
- Frontend routes live in `src/routes/`; reusable UI lives in `src/components/`.
- Backend HTTP routes live in `server/routes/`; shared server modules live in `server/` and `src/lib/ai/*.server.js` where appropriate.
- Keep secrets server-side. Never expose API keys through `VITE_*` variables, browser responses, logs, or generated application files.
- Authenticate every private API request and verify record ownership before accessing or modifying private data.
- All AI project planning, file generation, modification, and text completion must use the shared server-side `runCompletion()` engine.
- Preserve user-selected technology stacks. Explain incompatibilities rather than silently substituting technologies.
- Generation must remain staged and resumable; never report success when planned files are missing.
- Project source code must remain viewable, copyable, and exportable on every plan.
- Keep generated application preview execution isolated from the builder origin.
- Do not introduce a fixed project file-count limit.
- MySQL migrations are append-only. Add a new numbered migration for schema changes; do not rewrite migrations that may already have been applied.

## Commands
```bash
npm run dev
npm run lint
npm run build
npm test
npm run db:migrate
```

Do not commit generated build output, local secrets, or dependency directories.
