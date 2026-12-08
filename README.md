# Wajeeh AI Builder

A multi-stack AI software builder. The application frontend uses React 19 and Vite, the application API runs on Node.js + Express, and MySQL is the sole application database.

## Architecture

- **Frontend:** React 19, TanStack Router, TanStack Query, Vite (client-rendered SPA).
- **Backend:** Node.js and Express 5.
- **Database:** MySQL 8 using the `mysql2` driver.
- **AI providers:** Calls are made server-side. Provider API keys are read from Node.js environment variables and never exposed to browser code.

No Cloudflare services, Workers, D1, Wrangler, or Base44-hosted database services are part of the target architecture.

## Current migration status

The repository is being migrated away from Base44 in deliberate stages. The first-party MySQL data API supports project, file, version, provider, chat, and generation-history records. Express now provides first-party email/password authentication, email verification, password recovery, Google OAuth, and authenticated AI generation endpoints. The Base44 SDK is isolated behind a temporary compatibility adapter for existing accounts and one-time record import; it is not the target authentication or storage layer. The React UI is a client-rendered SPA. Vite handles frontend development/builds, while Express serves the production build and all application APIs.

## Requirements

- Node.js 22 or later
- npm
- MySQL 8.0 or later

## Local development

Copy `.env.example` to `.env`, configure the MySQL connection, then run:

```bash
npm install
npm run db:migrate
npm run dev
```

In development, Vite serves the frontend and proxies `/api` requests to Express on port 3001. In production, Express serves the built React SPA and its API from the same origin. Set `VITE_DATA_BACKEND=mysql` only after MySQL is provisioned, `npm run db:migrate` succeeds, and the authenticated legacy import can reach the API. AI requests are sent to `/api/ai/*`; provider credentials remain exclusively in the Node.js server environment.

## Authentication email delivery

Production registration and password recovery require SMTP settings in the Node.js environment. Development can print one-time verification codes to the API terminal when SMTP is not configured. Google sign-in additionally requires a Google OAuth client ID, client secret, and callback URL. First-party MFA currently supports authenticator apps (TOTP); SMS codes are not enabled because no SMS provider is configured. TOTP requires a persistent 32-byte hex `MFA_ENCRYPTION_KEY`, generated with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Keep this key unchanged and backed up; losing it makes enrolled authenticator factors unreadable. Never commit SMTP, OAuth, or encryption credentials.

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

- Keep database credentials and AI provider API keys in the Node.js server environment.
- Never put secrets in `VITE_*` variables or generated source code.
- `.env` is ignored by Git. Only the placeholder `.env.example` is committed.

## Migration principles

- Preserve existing user data and project functionality while replacing platform services.
- Keep provider credentials server-side.
- Use MySQL as the single source of truth for application records.
- Do not claim a migration step is complete until its replacement is implemented and checked.
- Generated project files must remain user-owned, viewable, copyable, and exportable without a source-code paywall.
