# Wajeeh AI Builder — Base44 Replacement Plan

## Goal and architecture

Replace all Base44 runtime, SDK, platform service, deployment, authentication, and persistence dependencies while preserving the existing product. The target is a React/Vite client, Node.js/Express API, MySQL persistence, first-party authentication, server-side AI providers, and isolated generated-app previews. Do not introduce paid services without explicit approval.

## Principles and release gates

- Inspect current main, feature branches, open PRs, migrations, and CI before each independent change; do not redo merged work.
- Keep provider secrets server-only. Authenticate all private routes, validate inputs, enforce per-user and project ownership, rate-limit expensive calls, and avoid logging credentials or prompts containing secrets.
- Preserve user-selected stacks. Require explicit human approval of each initial generation plan before generating files.
- Generate the complete plan without an arbitrary file count cap; process long projects in resumable batches and never mark incomplete output as successful.
- Generated code is read-only within the builder. Keep preview isolated from the builder origin. Provide working copy and export.
- Use small PRs, run available tests/CI, inspect diffs, and do not claim unrun checks passed.
- Never remove legacy adapters or account records until migration coverage and rollback have been verified.

## Phase-by-phase work

### 1. Repository and migration state inspection

**Status: ongoing, repeatedly verify.** Inspect `main`, the existing `architecture/node-express-mysql` branch, recent commits, all open PRs, CI, package manifests, source adapters, schemas, and migrations. Compare architecture branch with main before cherry-picking or editing. Record actual verified state in `MIGRATION_PROGRESS.md`.

### 2. Persistent architecture and progress documents

**Status: progress file created; plan being added.** Maintain this plan and a current progress checkpoint with outstanding work, Base44 references/dependencies, MySQL migration state, test results, branch/commit/PR status, blockers, and the exact next task.

### 3. Complete Base44 inventory

- Enumerate SDK imports, `@base44/sdk` and Base44 package usage; `VITE_BASE44_*`; token/localStorage access; legacy API endpoints; entity schema files; Base44 OAuth/MFA; hosted function routes; branding, scripts, deployment docs, and CI secrets.
- Classify each reference: active runtime, compatibility/migration-only, data schema/history, documentation, or harmless naming.
- Confirm removal gates and user-data portability before deleting legacy compatibility.

### 4. Replacement architecture

- Keep React 19 and Vite frontend with the existing router where it works; use Node.js + Express as the sole application server.
- Keep MySQL as the only application data store and the existing parameterized, ownership-scoped data layer.
- Keep AI integration behind Express endpoints and the shared server-side completion engine.
- Explicitly document preview isolation, session model, database schema, backup and migration procedure, local/prod configuration, and failure recovery.

### 5. MySQL and Express backend

- Verify pool configuration, health checks, safe shutdown, migrations, migration locking/atomicity assumptions, and production error responses.
- Complete first-party application data access for project/files, versions, conversations/messages, provider preferences, generation history and usage accounting.
- Audit input schemas, SQL parameters, ownership and project relationships, security headers, CSRF/session cookie controls, rate limits and error paths.
- Add database-backed tests and migrations only when schema changes are justified. Exercise migrations in CI with disposable MySQL; do not claim live DB validation without credentials.

### 6. React frontend migration

- Make first-party session auth and MySQL the normal configured path; remove accidental dependencies on Base44 SDK for routine auth/data use.
- Preserve login, registration, verification, reset, OAuth only when configured, profile/settings, project list, creation, and error/loading states.
- Remove editable workspace/editor controls; retain read-only Code view plus copy/export, isolated Preview, and AI change proposals that require review/approval.

### 7. AI provider and generation pipeline

- Keep provider credentials in Node.js env only; validate provider/model/base URL against supported policy and protect against SSRF for custom endpoints.
- Track usage (provider/model, duration, status, generated file count and safe token data if available), handle provider errors, and rate-limit endpoints.
- Make generation resumable and stage files in MySQL with explicit completeness checks.

### 8. Plan review and generation approval

- Separate plan creation from generation in the UX and API.
- Persist plan and state for the owned project. Present architecture, assumptions, incompatibilities, previewability, run instructions, stack tags, and every planned path for review.
- Allow review/edit of plan metadata and paths where appropriate; validate paths and reject duplicates/traversal.
- Only an explicit user approval action may transition the plan to approved and start generation. Reject generation for drafts/unapproved plans server-side. No fixed 8–20 file count requirement.

### 9. Preview, Code, copy, and export

- Render read-only source with syntax highlighting and copy-to-clipboard controls.
- Provide ZIP export and handle Unicode/safe relative paths and large file sets without arbitrary application caps.
- Preview static apps in a restrictive sandboxed iframe with CSP; do not inject executable generated code into the builder origin. For unsupported stacks show exact run instructions rather than a false working preview.

### 10. Authentication and security

- Complete first-party sessions, cookie flags, password hashing, email verification/reset, optional configured OAuth, and TOTP MFA with encrypted secrets, one-time challenges and replay prevention.
- Enforce account/session status and prevent account enumeration, CSRF, open redirects, token replay, weak challenge throttling, and cross-user/project access.
- Remove Base44 auth fallback only after all existing user cohorts have a supported transition; preserve account/data migration instructions and rollback window.

### 11. Testing and fixing

- Unit tests for plan validation, path normalization, state transitions, generation completeness, security policy, and export.
- Integration tests for Express auth, ownership/data operations, approval gating, staged generation and migration application.
- Run lint, unit/integration tests, build, and CI. Record exact commands/results and blockers.

### 12. Base44 removal verification

- Search all tracked files and dependency lockfiles for Base44 SDK/runtime/branding/infrastructure and VITE_BASE44 variables.
- Confirm no active imports, runtime URL calls, authentication fallback, entity adapter, cloud function or deployment integration remain.
- Delete legacy schema/reference material only after preserving required data migration documentation and confirming no consumer.
- Reinstall dependencies from lockfile and run complete CI; review secrets and bundle output.

### 13. Documentation and final verification

- Update README, environment examples, deployment and backup instructions, migration history, security notes, API contracts, test instructions, and progress/plan state.
- Verify main/feature branch/PR status, current commit, CI runs and Base44 inventory one final time. Report any remaining credential or production rollout blocker without inventing success.

## Safest next implementation

The existing first-party auth and MySQL data paths are already in place, but the live app still has a legacy backend selector and legacy account exchange; automatically switching or deleting those paths could strand existing users. The safest next code change is therefore a backward-compatible planning/generation correction on the already-existing `migration/plan-review-and-progress` branch: remove the fixed 8–20-file rule and ensure generation cannot begin until a user reviews and approves the plan. This delivers a required product safety boundary without making an unverified production data/auth cutover.
