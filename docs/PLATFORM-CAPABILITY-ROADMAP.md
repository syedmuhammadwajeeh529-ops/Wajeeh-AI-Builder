# Wajeeh AI Builder platform capability roadmap

Last reviewed: 27 December 2026

This roadmap compares the current repository with the capabilities that matter in a full AI app-building platform. The goal is not to clone every Base44 feature. Wajeeh AI Builder should own its generation engine, projects, user data, provider configuration, preview, deployment path, and usage economics.

## Current repository capabilities

Confirmed from the current `main` source and migrations:

- React 19 + Vite frontend, Express 5 API, and MySQL 8 as the sole application database.
- First-party email/password authentication, email verification, password recovery, Google OAuth, HttpOnly session cookies, optional TOTP MFA with one-time recovery codes, replay-safe second-factor login challenges, and owner-scoped active-session/device management. Verification and password-reset tokens are atomically single-use; password reset and session revocation are transactional and covered by MySQL concurrency tests.
- Per-user ownership checks in the MySQL data API.
- Project creation, file tree and source editing, AI-assisted change proposals, explicit review before applying changes, ZIP export, project version records, and private file attachments on workspace chat messages.
- Exactly two generation modes: Auto builds from the initial idea without follow-up questions or approval pauses; Plan asks questions, uses the answers to prepare a plan, and waits for approval. Stack preset/custom selection remains separate.
- AI planning followed by bounded file-generation batches, missing-file retries, and visible failure when required files remain missing.
- Distinct audio notifications for generation completion and AI attention requests, with a saved on/off preference and browser-gesture audio unlocking.
- A server-side AI engine with OpenAI-compatible adapters for Google Gemini, OpenRouter, and OpenAI; encrypted per-user credentials, a model capability/pricing catalog, model-specific request parameters, and pricing-aware automatic failover.
- Basic project dashboard and generation history.
- An owner-scoped static diagnostics center with JSON/JavaScript/plain-TypeScript syntax checks, local-import resolution, manifest/setup checks, unsafe-path detection, and editor navigation; it also produces metered AI repair proposals with user approval, a version snapshot, and stale-file conflict protection. A separate Docker runner supports bounded Node.js/npm build and test checks, plus isolated long-running Node.js application processes with owner-scoped start/stop/log APIs and grouped runtime errors. Generated processes run without network access or published host ports and never execute inside the API process.
- A database foundation for plans, subscriptions, monthly message/integration credit periods, a credit ledger, and daily message limits (`migrations/0005_credit_system.sql`).

## Base44-style capabilities worth building

| Capability | Current state | Priority | Product decision |
| --- | --- | --- | --- |
| AI builder chat and plan-before-build | Present in the current generation/workspace flow | Keep improving | Keep Build, Discuss, and Plan as distinct user journeys. |
| Project database and authentication | Present for Wajeeh accounts and project records | High | Add a visual schema/data manager for generated apps later. |
| Usage limits and credit visibility | Fractional token metering, task-scoped sessions, overage-safe completion, local reset countdowns, database-backed ledger tests, and a 25-project Free cap are enforced on main | Complete | Keep server-side enforcement and the readable usage ledger. |
| Subscription checkout and plan management | Stripe packages exist, but no complete checkout/webhook entitlement flow was confirmed | P1 | Build only after metering is reliable. |
| Multiple AI providers and model choice | Gemini, OpenRouter, and OpenAI adapters; encrypted per-user credentials; supported model catalog; capability metadata; built-in token pricing; connection tests; and pricing-aware automatic failover are implemented | P1 | Keep the catalog and provider pricing current; add more providers only with verified endpoint compatibility. |
| File uploads and durable asset storage | Private project-scoped uploads are stored in MySQL; every workspace message accepts multiple attachments with no per-message count cap. Text/code formats are added to AI context; other binary formats remain downloadable. | P1 | Move large-scale assets to private object storage when configured; add format-specific document/image extraction and account storage visibility. |
| Version history and restore | Snapshot preview, file-level added/modified/deleted comparison, line-level text diffs, and backup-protected restore are implemented | Complete | Keep ownership checks on every snapshot operation and handle binary files without rendering them as text. |
| Testing, logs, and AI-assisted repair | Static diagnostics, metered AI repair proposals, isolated Node.js/npm build/test checks, and long-running isolated runtime processes with owner-scoped logs and grouped errors are implemented | Complete | Extend stack/runtime support and improve observability as deployment capabilities are added. |
| Deployments, hosting, and custom domains | No complete publish/deploy service was confirmed | P1 | Add deployment targets and environment-variable management without locking generated apps to Wajeeh. |
| Connectors and third-party integrations | No general OAuth connector manager was confirmed | P2 | Add secure OAuth/API connections and reusable integration actions. |
| Workflow automation and schedules | No workflow engine was confirmed | P2 | Add event, schedule, webhook, and manual triggers with execution history. |
| Analytics | Current dashboard has basic project/generation counts, not a complete product analytics system | P2 | Add generation success, build duration, credit costs, deployment health, and project activity. |
| Real-time team collaboration | Not confirmed | P3 | Defer until individual project workflows and permissions are stable. |
| Custom API builder | Generic internal data and AI APIs exist; a generated-app API designer was not confirmed | P3 | Add endpoint definitions, auth policies, request testing, and API documentation. |
| Two-factor authentication and account/device security | Present | Complete | TOTP enrollment, encrypted factor secrets, one-time recovery codes, password/Google MFA challenges, replay prevention, and owner-scoped session/device controls are implemented. |

## Wajeeh-specific capabilities Base44 parity alone does not solve

These are product requirements, not cosmetic extras:

1. **Provider independence:** provider adapters, per-model capability metadata, built-in/overridable pricing, health checks, fallback chains, and clear provider outage messages. Never expose provider secrets to the browser.
2. **Portable generated projects:** source files remain viewable, copyable, downloadable, and independently runnable. Generated apps must not require Wajeeh's runtime unless the user explicitly chooses a Wajeeh-hosted service.
3. **Generation integrity:** approved plans, resumable batches, per-file validation, syntax/build checks, repair proposals, and no false “completed” state for partial output.
4. **Safe previews:** execute generated code away from the builder origin, with resource limits and no access to builder cookies, database credentials, or server secrets.
5. **Reliable change control:** show proposed file changes, let the user approve/reject them, preserve snapshots, and make rollback a first-class operation.
6. **Transparent economics:** estimate cost before expensive operations, charge reported provider token usage server-side, make usage recording idempotent, finish already-started tasks even when they overdraw, and provide a readable usage ledger.
7. **Security by default:** per-user and per-project authorization, encrypted secrets, audit trails for sensitive actions, dependency/security checks, backups, and rate limits.

## Implementation sequence

### P0: Usage and credit enforcement
- [x] Reuse the existing subscription and credit schema, extending message balances to fractional values and signed overage.
- [x] Capture provider-reported input, output, and cached-input tokens and price them by provider/model.
- [x] Convert provider cost using the configurable USD value of one message credit (initially $0.01 per credit).
- [x] Let a task that starts with a positive daily and monthly balance finish fully; record the complete cost and block the next task if either balance is exhausted.
- [x] Keep generation planning and all file batches in one idempotent usage session.
- [x] Add authenticated usage summary and ledger-history APIs.
- [x] Show fractional monthly/daily balances plus exact local reset times and live countdowns.
- [x] Run CI and database-backed concurrency/idempotency tests; latest verified CI and export workflows passed on the merged main commit.
- [ ] Add integration-credit consumption when actual connector/integration actions are introduced.

### P1: AI engine and project reliability
- [x] Add OpenAI-compatible provider adapters for Gemini, OpenAI, and OpenRouter, with provider-specific endpoints/headers, model allowlists, server-side keys, and adapter tests.
- [x] Add provider selection, connection health checks, retry policy, and configurable automatic failover for transient provider failures.
- [x] Add encrypted per-user provider credentials with AES-256-GCM, owner/provider authenticated encryption, a dedicated MySQL table, and owner-scoped credential APIs.
- [x] Expand the supported Gemini and OpenAI model catalogs with context/output limits, model-supported modalities, structured-output/function-calling metadata, reasoning defaults, and built-in token pricing.
- [x] Apply model-specific request parameters and price-aware automatic routing; skip providers without a configured price instead of silently treating them as free.
- [x] Show heuristic token, provider-cost, and message-credit estimates in Plan review and Auto generation progress.
- [x] Save project file checkpoints and resume only missing/incomplete planned files using the existing usage session.
- [x] Add explicit generation pause/cancel controls that request active-provider abort, preserve completed batches and checkpoints, stop at safe batch boundaries, and allow resume with a fresh job ID.
- [x] Add version diff/restore with per-file change status, line-level text diffs, owner-scoped comparison, and backup-protected restoration.
- [x] Add a safe static diagnostics center for JSON, JavaScript/plain-TypeScript syntax, relative imports, project manifests, file paths, and setup warnings, with owner-scoped API access and workspace editor navigation.
- [x] Add metered AI repair proposals limited to existing non-sensitive files, user review, snapshot-backed apply, and stale-file conflict detection.
- [x] Implement and verify isolated Node.js/npm build/test execution, execution logs, and grouped build/test errors.
- [x] Add long-running generated-app runtime logs and error grouping using an isolated Docker process, owner-scoped controls, bounded logs, and normalized error groups.

### P2: Production app lifecycle
- Add private asset storage and secure file uploads.
- [x] Add owner-scoped deployment profiles and draft deployment records, backed by MySQL migrations and authenticated APIs.
- [x] Add owner/project-scoped deployment environment secrets with AES-256-GCM encryption, authenticated encryption context, metadata-only listing, and masked write responses.
- [x] Add immutable, SHA-256-checksummed ZIP artifacts linked to immutable project-version snapshots, with owner-scoped metadata/download APIs and secret-file exclusions.
- [x] Add a Netlify ZIP deployment adapter, encrypted-token resolution, owner-scoped execution/status/log APIs, and provider-safe error handling.
- [x] Add owner-scoped Netlify custom domains, TXT ownership challenges, DNS target verification, provider assignment, SSL provisioning checks, and domain removal.
- [ ] Add safe deployment rollback and verification.
- [x] Complete TOTP MFA and account/device security controls: encrypted RFC 6238 TOTP enrollment, one-time recovery codes, password/Google second-factor challenges, replay protection, and active-session/device revocation.
- Add Stripe checkout, signed webhooks, subscription changes, invoices, and entitlement synchronization.

### P3: Extensibility and teams
- Add OAuth connectors and custom API integrations.
- Add event-driven and scheduled workflows with retries and execution logs.
- Add generated-app analytics and builder product analytics.
- Add project sharing, team roles, collaboration, and audit history.
- Add visual data/schema tools and API documentation/testing.

### Test and production-build verification completed in Change 10

- [x] Apply all MySQL migrations in CI before tests.
- [x] Run the complete Node.js automated and database-integration test suite.
- [x] Run ESLint and the production Vite build in CI.
- [x] Run the dedicated project-export verification workflow.
- [x] Add an optional live Gemini API smoke test, automatically exercised when the `GEMINI_API_KEY` GitHub Actions secret is configured; otherwise it is explicitly reported as skipped.

### Security verification completed in Change 9

- [x] Make email-verification codes single-use under concurrent requests.
- [x] Make password-reset tokens single-use under concurrent requests.
- [x] Commit password changes, token consumption, and session revocation in one transaction.
- [x] Add MySQL-backed concurrency, expiry, and exhausted-attempt tests for token consumption.

Remaining security work includes broader operational controls such as audit trails, dependency/security checks, backups, and rate-limit review.

### Feature 9: TOTP MFA and account/device security completed

- [x] Add RFC 6238 TOTP secret generation, Base32 handling, provisioning URIs, verification windows, and AES-256-GCM encryption with a dedicated server-side key.
- [x] Add authenticated enrollment, confirmation, disable, and status endpoints; issue ten one-time recovery codes and store only their SHA-256 hashes.
- [x] Require a second factor after password and Google sign-in; use short-lived hashed challenges, HttpOnly OAuth challenge cookies, bounded attempts, and TOTP step replay prevention.
- [x] Add sign-in UI for authenticator and recovery codes plus settings UI for enrollment, recovery-code display, and disable.
- [x] Add owner-scoped active-session/device listing, individual revocation, revoke-other-sessions, and current-session sign-out.
- [x] Keep internal session identifiers out of the public `/api/auth/me` response.
- [x] Run MySQL migrations, complete integration tests, lint, production build, and project-export verification in CI before merging each change.
## User-requested generation and notification features

- [x] **Auto and Plan modes:** exactly two generation modes. Auto generates from the initial idea without follow-up questions or approval interruptions. Plan asks relevant questions, uses the answers to prepare a plan, and waits for approval before generating. Stack preset/custom selection remains independent.
- [x] **Audio attention notifications:** a three-note completion melody and a distinct attention alert when questions or a proposed plan need the user. Users can enable or disable sounds in General settings. Web Audio is unlocked by a real pointer/keyboard gesture to respect browser autoplay restrictions.
