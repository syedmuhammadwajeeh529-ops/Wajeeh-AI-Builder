# Wajeeh AI Builder

A multi-stack AI software builder. The application frontend uses React 19 and Vite, the application API runs on Node.js + Express, and MySQL is the sole application database.

## Architecture

- **Frontend:** React 19, TanStack Router, TanStack Query, Vite (client-rendered SPA).
- **Backend:** Node.js and Express 5.
- **Database:** MySQL 8 using the `mysql2` driver.
- **AI providers:** Google Gemini, OpenAI, and OpenRouter through a shared OpenAI-compatible Chat Completions adapter. Gemini is the default; supported models include Gemini Helium, Gemini 4/3.x, and GPT-6/GPT-4.1 families. Automatic routing uses deployment keys or encrypted per-user keys, and only providers with configured token pricing are eligible for billable generation.

No Cloudflare services, Workers, D1, or Wrangler are part of the architecture.

Express provides email/password authentication, email verification, password recovery, Google OAuth, the MySQL data API for projects, files, versions, providers, chat and generation history, and authenticated AI generation endpoints. The React UI is a client-rendered SPA. Vite handles frontend development and builds, while Express serves the production build and all application APIs.

The provider settings and server-side routing layer support Gemini, OpenRouter, and OpenAI. See [docs/AI-PROVIDERS.md](docs/AI-PROVIDERS.md) for API-key setup, model allowlists, automatic failover, and security details.

Authenticator-based two-factor authentication (TOTP) is available in Workspace Settings → Security. Users can enroll an authenticator app, save one-time recovery codes, verify a second factor after password or Google sign-in, and review/revoke active sessions. TOTP secrets are encrypted at rest with a dedicated server-side AUTH_MFA_ENCRYPTION_KEY.

## Requirements

- Node.js 22 or later
- npm
- MySQL 8.0 or later
- A Google Gemini API key for the default AI provider (OpenRouter and OpenAI keys are optional)

## Local development

Copy `.env.example` to `.env`, configure the MySQL connection and set `GEMINI_API_KEY`. Add `OPENROUTER_API_KEY` and/or `OPENAI_API_KEY` if you want those providers available, then run:

```bash
npm install
npm run db:migrate
npm run dev
```

In development, Vite serves the frontend and proxies `/api` requests to Express on port 3001. In production, Express serves the built React SPA and its API from the same origin. AI requests are sent to `/api/ai/*`; provider credentials are resolved only inside the Node.js server, and personal keys are encrypted at rest.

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

The launch Free plan currently provides 125 AI message credits per calendar month and a 25-message daily cap (UTC). A project-generation action shares one idempotent usage session across planning and all file batches. The database also grants 500 monthly integration credits, but these are not consumed until integration actions are implemented. The Free plan also enforces a maximum of 25 saved projects per account. Project idea-generation quotas and GitHub push limits are not yet defined or enforced. Paid plans are deferred until real-user feedback establishes what to offer. See [docs/FREE-PLAN-USAGE.md](docs/FREE-PLAN-USAGE.md) for the current policy and what is not yet available.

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

- Keep database credentials and deployment-level provider API keys in the Node.js server environment. Gemini uses `GEMINI_API_KEY`; optional OpenRouter and OpenAI use `OPENROUTER_API_KEY` and `OPENAI_API_KEY`. Personal provider keys saved by users are encrypted with AES-256-GCM before storage; configure a stable `PROVIDER_CREDENTIALS_ENCRYPTION_KEY` on the Node.js server to enable this feature.
- TOTP MFA secrets use a separate AES-256-GCM key, `AUTH_MFA_ENCRYPTION_KEY`. Generate a random 32-byte key independently from the provider/deployment key, keep it stable, and back it up securely. Changing or losing this key makes enrolled authenticator factors unreadable.
- Never put secrets in `VITE_*` variables or generated source code. Provider keys must remain server-side.
- `.env` is ignored by Git. Only the placeholder `.env.example` is committed.

## Migration principles

- Preserve existing user data and project functionality while replacing platform services.
- Keep provider credentials server-side; personal keys are encrypted before database writes and never returned by the API.
- Use MySQL as the single source of truth for application records.
- Do not claim a migration step is complete until its replacement is implemented and checked.
- Generated project files must remain user-owned, viewable, copyable, and exportable without a source-code paywall.


## Isolated generated-project checks

The diagnostics dialog can run declared Node.js/npm build and test scripts in a Docker sandbox. The API host must have Docker installed and its daemon accessible to the API process. The first version supports projects with `package.json` and a committed `package-lock.json` or `npm-shrinkwrap.json`.

The workspace diagnostics panel also supports starting and stopping a long-running Node.js application process and inspecting its recent output with grouped errors. It requires `package.json`, `package-lock.json` or `npm-shrinkwrap.json`, and a `start` or `dev` script. Runtime containers have bounded CPU, memory, process count, and filesystem space; dependencies are installed with lifecycle scripts disabled, then container networking is disconnected before the app starts. No host port is published, so this is process/log diagnostics rather than a public preview or hosting service. Runtime state is ephemeral; stop the process from the diagnostics panel when finished.

The runner excludes environment files, common credential files, and source files containing recognized credential formats. It installs dependencies with lifecycle scripts disabled, then runs the project's build and test scripts in separate containers with network access disabled. Containers use a non-root user, a read-only root filesystem, dropped Linux capabilities, no-new-privileges, and CPU, memory, process, file-size, and time limits. The runner never falls back to executing project code in the API process.

`PROJECT_RUNNER_IMAGE` optionally selects the Node.js runner image. It defaults to `node:22-alpine`; production deployments should pin this setting to a reviewed image digest and keep the image patched. The build/test runner is separate from the long-running runtime controls described above; neither feature provides public hosting or preview.


### Deployment foundation

The authenticated `/api/deployments` API currently supports owner-scoped deployment profile creation/listing/deletion and draft deployment record creation/listing/lookup. Profile configuration is non-secret metadata only. Project environment secrets are stored separately with AES-256-GCM encryption using the stable server-side `PROVIDER_CREDENTIALS_ENCRYPTION_KEY`; the API returns names and masked status only, never secret values. Configure and back up the key before storing secrets. Draft records do not build, publish, or claim to host an application.

The authenticated `/api/mfa` API supports TOTP enrollment/status, one-time recovery codes, and active-session listing/revocation. `/api/auth/mfa/verify` completes password or Google sign-in challenges without creating a session before the second factor is verified. TOTP secrets are encrypted using AUTH_MFA_ENCRYPTION_KEY; recovery codes and login challenge tokens are stored only as hashes.

The authenticated `/api/deployment-secrets` API supports listing secret metadata at `GET /projects/:projectId`, setting or replacing a secret at `PUT /projects/:projectId/:NAME` with a JSON `value`, and deleting it with `DELETE` on the same path. Names must use uppercase environment-variable syntax. Values are encrypted before database writes and are not returned by any secret-management endpoint.

The authenticated `/api/deployment-artifacts` API creates immutable ZIP artifacts from an owned project-version snapshot (`POST /projects/:projectId` with `sourceVersionId`), lists artifact metadata (`GET /projects/:projectId`), and downloads an owned artifact (`GET /:artifactId/download`). Each artifact records its source version, file count, byte size, and SHA-256 checksum. Build inputs exclude `.env` files other than safe examples, common credential stores (including npm/Python package credentials, SSH/AWS/Docker credentials, service-account JSON, and private-key files), `.git`, and `node_modules`. Deployment secret names using the `VITE_` prefix are rejected because Vite exposes those values to browser code. An artifact is created once per project version and cannot be overwritten.

The first live hosting adapter is Netlify. Create a deployment profile with `providerKey: "netlify"` and non-secret `config.siteId`, save the Netlify personal access token as the encrypted project secret `NETLIFY_AUTH_TOKEN`, create an immutable artifact from a project version, then call `POST /api/deployments/:deploymentId/execute` with `{ "artifactId": "..." }`. The API uploads the ZIP through Netlify's deploy API, waits for a ready state, and stores the provider deployment ID and public URL. `GET /api/deployments/:deploymentId/logs` returns bounded owner-scoped deployment events. Provider tokens are never included in deployment logs or responses. Additional providers can be added behind the same adapter boundary.


### Custom domains

The authenticated `/api/deployments/:deploymentId/domains` endpoints manage custom domains for ready Netlify deployments. Create a domain with `{ "domain": "www.example.com", "recordType": "subdomain" }`; the API returns a unique TXT ownership challenge and DNS instructions. Add the supplied TXT record and the requested A/ALIAS or CNAME record at your DNS provider, then call `POST /api/deployments/:deploymentId/domains/:domainId/verify`. Verification checks DNS, attaches the domain through Netlify, and requests SSL provisioning. The status progresses through `pending_verification`, `pending_dns`, `pending_ssl`, and `active`. Domain ownership is reserved globally in MySQL to prevent two builder accounts claiming the same domain.
