# Wajeeh AI Builder

A multi-stack AI software builder. The application frontend uses React 19 and Vite, the application API runs on Node.js + Express, and MySQL is the sole application database.

## Architecture

- **Frontend:** React 19, TanStack Router, TanStack Query, Vite.
- **Backend:** Node.js and Express 5.
- **Database:** MySQL 8 using the `mysql2` driver.
- **AI providers:** Calls are made server-side. Provider API keys are read from Node.js environment variables and never exposed to browser code.

No Cloudflare services, Workers, D1, Wrangler, or Base44-hosted database services are part of the target architecture.

## Current migration status

The repository is being migrated away from Base44 in deliberate stages. The existing Base44 authentication and entity adapter are retained temporarily while first-party Express authentication and MySQL persistence are implemented. Do not remove the legacy adapter until its replacement has been wired up and existing user/project data can be migrated safely.

## Requirements

- Node.js 22 or later
- npm
- MySQL 8.0 or later

## Local development

Copy `.env.example` to `.env`, configure the MySQL connection, then run:

```bash
npm install
npm run dev
```

The frontend runs on Vite and proxies `/api` requests to the Express server on port 3001. The Express server can also be started separately with `npm run dev:backend`.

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
