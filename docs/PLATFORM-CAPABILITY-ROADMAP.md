# Wajeeh AI Builder platform capability roadmap

Last reviewed: 27 December 2026

This roadmap compares the current repository with the capabilities that matter in a full AI app-building platform. The goal is not to clone every Base44 feature. Wajeeh AI Builder should own its generation engine, projects, user data, provider configuration, preview, deployment path, and usage economics.

## Current repository capabilities

Confirmed from the current `main` source and migrations:

- React 19 + Vite frontend, Express 5 API, and MySQL 8 as the sole application database.
- First-party email/password authentication, email verification, password recovery, Google OAuth, and HttpOnly session cookies. Verification and password-reset tokens are atomically single-use; password reset and session revocation are transactional and covered by a MySQL concurrency test.
- Per-user ownership checks in the MySQL data API.
- Project creation, file tree and source editing, AI-assisted change proposals, explicit review before applying changes, ZIP export, and project version records.
- AI planning followed by bounded file-generation batches, missing-file retries, and visible failure when required files remain missing.
- A server-side AI engine with Gemini as the currently enabled provider.
- Basic project dashboard and generation history.
- A database foundation for plans, subscriptions, monthly message/integration credit periods, a credit ledger, and daily message limits (`migrations/0005_credit_system.sql`).

## Base44-style capabilities worth building

| Capability | Current state | Priority | Product decision |
| --- | --- | --- | --- |
| AI builder chat and plan-before-build | Present in the current generation/workspace flow | Keep improving | Keep Build, Discuss, and Plan as distinct user journeys. |
| Project database and authentication | Present for Wajeeh accounts and project records | High | Add a visual schema/data manager for generated apps later. |
| Usage limits and credit visibility | Fractional token metering, task-scoped sessions, overage-safe completion, and local reset countdowns are implemented on this branch; CI is pending | P0 | Meter server-side, enforce atomically, and expose a transparent ledger. |
| Subscription checkout and plan management | Stripe packages exist, but no complete checkout/webhook entitlement flow was confirmed | P1 | Build only after metering is reliable. |
| Multiple AI providers and model choice | Only Gemini is enabled | P1 | Add server-side provider adapters, encrypted user secrets, model capability checks, and failover. |
| File uploads and durable asset storage | Project source is stored in MySQL; a general user asset-storage service was not confirmed | P1 | Add private object storage, signed uploads/downloads, quotas, and ownership checks. |
| Version history and restore | Version records are created; complete diff/restore workflow was not confirmed | P1 | Make snapshots restorable and show file-level diffs before rollback. |
| Testing, logs, and AI-assisted repair | No complete generated-app test/diagnostics center was confirmed | P1 | Add build/test results, runtime logs, error grouping, and repair proposals. |
| Deployments, hosting, and custom domains | No complete publish/deploy service was confirmed | P1 | Add deployment targets and environment-variable management without locking generated apps to Wajeeh. |
| Connectors and third-party integrations | No general OAuth connector manager was confirmed | P2 | Add secure OAuth/API connections and reusable integration actions. |
| Workflow automation and schedules | No workflow engine was confirmed | P2 | Add event, schedule, webhook, and manual triggers with execution history. |
| Analytics | Current dashboard has basic project/generation counts, not a complete product analytics system | P2 | Add generation success, build duration, credit costs, deployment health, and project activity. |
| Real-time team collaboration | Not confirmed | P3 | Defer until individual project workflows and permissions are stable. |
| Custom API builder | Generic internal data and AI APIs exist; a generated-app API designer was not confirmed | P3 | Add endpoint definitions, auth policies, request testing, and API documentation. |
| Two-factor authentication | Database tables exist, but the README says the user-facing feature is not available | P2 | Complete TOTP enrollment, recovery codes, challenge flow, and session/device management. |

## Wajeeh-specific capabilities Base44 parity alone does not solve

These are product requirements, not cosmetic extras:

1. **Provider independence:** provider adapters, per-model capability metadata, health checks, fallback chains, and clear provider outage messages. Never expose provider secrets to the browser.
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
- Add OpenAI-compatible provider adapters (for example Gemini, OpenAI, and OpenRouter) plus non-compatible adapters where justified.
- Add encrypted provider credentials, model selection, provider health checks, retry policy, and configurable failover.
- Add generation cost estimation, resumable generation jobs, and explicit cancellation.
- Add version diff/restore and a generated-project test/diagnostics center.

### P2: Production app lifecycle
- Add private asset storage and secure file uploads.
- Add deployment profiles, build artifacts, deploy logs, environment secrets, custom domains, and rollback.
- Complete TOTP MFA and account/device security controls.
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

Remaining security work includes TOTP MFA, account/device management, encrypted user-managed provider secrets, and broader operational controls.

## Deferred product requirements (after the current roadmap)

These two user-requested features are deliberately scheduled after the existing platform reliability and lifecycle work is complete:

1. **Two generation modes:**
   - **Auto:** generate the complete requested website, game, app, or other project from the initial idea without follow-up questions or approval interruptions.
   - **Plan:** ask relevant clarifying questions first, use the answers to prepare and propose the project plan, then generate according to the user's answers.
   - Technology stack preset/custom selection remains a separate setting, not a generation mode.
2. **Audio attention notifications:** play a distinct completion sound when generation finishes and a different question/attention sound when the AI needs user input or has a proposed plan ready. Include sound preferences and handle browser audio/autoplay permissions gracefully.

## Scope guardrails

- Keep the existing React + Express + MySQL architecture. Do not add Base44 runtime dependencies, Cloudflare Workers, D1, or Wrangler.
- Keep the `base44` branch untouched as the historical source.
- Develop work on feature branches. Do not merge to `main` until CI and the relevant integration tests pass.
- Keep generated source exportable on every plan. Monetize hosted services, premium capacity, and convenience, not ownership of source code.
- Do not ship placeholder buttons or claim a capability is complete until the full user flow is implemented and tested.
