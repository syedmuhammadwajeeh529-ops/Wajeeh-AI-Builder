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

Production registration and password recovery require SMTP settings in the Node.js environment. Development can print one-time verification codes to the API terminal when SMTP is not configured. Google sign-in additionally requires a Google OAuth client ID, client secret, and callback URL. Never commit SMTP or OAuth credentials.

## Database migrations

SQL migrations live in `migrations/` and are applied in filename order:

```bash
npm run db:migrate
```

The runner records applied filenames in `schema_migrations` and skips them on later runs. Back up an existing database before applying schema changes.

## Production start

```bash
npm run build
npm start
```

Express serves the built frontend from `dist/` and exposes the API on the same origin.

## Quality checks

```bash
npm run lint
npm run build
```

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
