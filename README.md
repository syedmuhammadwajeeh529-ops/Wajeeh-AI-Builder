# Wajeeh AI Builder

A multi-stack AI software builder. The application frontend uses React 19 and Vite, the application API runs on Node.js + Express, and MySQL is the sole application database.

## Architecture

- **Frontend:** React 19, TanStack Router, TanStack Query, Vite (client-rendered SPA).
- **Backend:** Node.js and Express 5.
- **Database:** MySQL 8 using the `mysql2` driver.
- **Initial AI provider:** Google Gemini 3.8 Flash. Provider calls run server-side and the API key is read from the Node.js environment, never exposed to browser code.

No Cloudflare services, Workers, D1, or Wrangler are part of the architecture.

Express provides email/password authentication, email verification, password recovery, Google OAuth, the MySQL data API for projects, files, versions, providers, chat and generation history, and authenticated AI generation endpoints. The React UI is a client-rendered SPA. Vite handles frontend development and builds, while Express serves the production build and all application APIs.

The initial release intentionally exposes one AI provider, Google Gemini. Additional providers can be added after the core generation flow is stable.

Two-factor authentication is not currently available.

## Requirements

- Node.js 22 or later
- npm
- MySQL 8.0 or later
- A Google Gemini API key for AI generation

## Local development

Copy `.env.example` to `.env`, configure the MySQL connection and set `GEMINI_API_KEY`, then run:

```bash
npm install
npm run db:migrate
npm run dev
```

In development, Vite serves the frontend and proxies `/api` requests to Express on port 3001. In production, Express serves the built React SPA and its API from the same origin. AI requests are sent to `/api/ai/*`; provider credentials remain exclusively in the Node.js server environment.

## Authentication email delivery

Production registration and password recovery require SMTP settings in the Node.js environment. Development can print one-time verification codes to the API terminal when SMTP is not configured. Google sign-in additionally requires a Google OAuth client ID, client secret, and callback URL. Verification and password-reset tokens are consumed atomically in MySQL; password changes and revocation of existing sessions commit together. Concurrent reuse, expired tokens, and tokens that have exhausted their attempt allowance are rejected. Never commit SMTP or OAuth credentials.

## Database migrations

SQL migrations live in `migrations/` and are applied in filename order:

```bash
npm run db:migrate
```

The runner records applied filenames in `schema_migrations` and skips them on later runs. Back up an existing database before applying schema changes.

## Usage and credits

The credit schema in `migrations/0005_credit_system.sql` defines subscription entitlements, monthly message/integration periods, a credit ledger, and a daily message limit. The usage service provisions the Free plan for newly registered accounts when needed and enforces message credits transactionally on authenticated AI actions.

The current Free plan allowance is 125 AI messages per calendar month and 25 per UTC day. A single project-generation action shares one idempotency key across planning and all file batches, so retries and batches do not each consume another message credit. Provider connection tests are not metered. Failed AI HTTP actions are refunded. The authenticated usage endpoints are:

- `GET /api/usage` — current plan, monthly balance, and daily balance.
- `GET /api/usage/history` — recent credit ledger entries (optional `limit`, maximum 100).

Integration credits are provisioned in the plan schema but are not yet consumed because the general connector/action system has not been implemented. Paid checkout and subscription management are also not yet complete.

See [docs/PLATFORM-CAPABILITY-ROADMAP.md](docs/PLATFORM-CAPABILITY-ROADMAP.md) for the audited feature gaps and implementation sequence.

## Production start

```bash
npm run build
npm start
```

Express serves the built frontend from `dist/` and exposes the API on the same origin.

## Quality checks

```bash
npm run db:migrate
npm test
npm run lint
npm run build
```

GitHub Actions runs these checks against MySQL 8.4. When the repository secret `GEMINI_API_KEY` is configured, the test suite also makes a short live request to Gemini 3.8 Flash and verifies the returned marker. Without that secret, the live-provider test is explicitly skipped; mocked provider tests still run.

## Environment and secrets

- Keep database credentials and the Gemini API key in the Node.js server environment.
- Never put secrets in `VITE_*` variables or generated source code.
- `.env` is ignored by Git. Only the placeholder `.env.example` is committed.

## Migration principles

- Preserve existing user data and project functionality while replacing platform services.
- Keep provider credentials server-side.
- Use MySQL as the single source of truth for application records.
- Do not claim a migration step is complete until its replacement is implemented and checked.
- Generated project files must remain user-owned, viewable, copyable, and exportable without a source-code paywall.
