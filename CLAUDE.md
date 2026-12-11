# Wajeeh AI Builder

This is the primary product and implementation guide for Claude Code working in this repository.

Read this file first, then read `AGENTS.md` for repository-wide engineering rules and `README.md` for the verified current architecture. Follow any feature-specific document linked from this file when working on that feature.

## 1. Product goal

Build and maintain an independent, multi-stack AI software builder owned by this project. It should provide the core experience of an AI app-building platform while using our own application, authentication, backend, database, AI-provider integrations, project storage, and generation workflows.

This is not a Base44-hosted application. Do not add a runtime dependency on Base44 or recreate Base44 branding. Existing Base44-era code may be inspected as a reference during migration, but replace platform-dependent behaviour with our own implementation.

The product must let users describe software they want to build, review a proposed plan, approve generation, inspect and modify generated files, preview their projects, and retain ownership of their source code.

## 2. Documentation and truth labels

Product requirements are being collected and documented feature by feature. Keep documentation understandable and focused:

- The root `CLAUDE.md` is the entry point and overall product guide.
- `AGENTS.md` contains repository-wide coding and safety conventions. Do not duplicate it unnecessarily.
- `docs/` is for focused feature guides, with one main feature per document.
- The technology-stack guide must explain each selected framework/library and the responsibility it has in this project.
- Link feature guides from this file as they are created. Do not invent links to documents that do not exist yet.

Every feature document and implementation note must distinguish these states:

- **EXISTING**: verified in the current repository and working code.
- **PLANNED**: a requirement that has been specified but is not confirmed as implemented.
- **NOT IMPLEMENTED**: explicitly known to be absent.
- **NEEDS VERIFICATION**: mentioned in older notes or documentation, but not yet checked against the current code.

Do not describe a planned feature as completed. Inspect the current branch before making claims about implementation status. If documentation and code disagree, report the mismatch and treat the code as evidence of current behaviour; update the documentation when the correct behaviour is clear.

## 3. Current verified architecture

According to the current project configuration and README:

- **Frontend:** React 19, Vite, TanStack Router, TanStack Query.
- **Backend:** Node.js and Express 5.
- **Database:** MySQL 8 using `mysql2`.
- **Validation:** Zod is installed and repository guidance requires validation of server-function inputs.
- **Styling/UI:** Tailwind CSS, Radix UI components, Lucide icons, and the existing UI dependencies in `package.json`.

Use the existing project dependencies and patterns where appropriate. Do not add another framework, database, hosting platform, or large dependency without explaining why it is needed.

The intended architecture is a React single-page application served by the Express backend in production. Express owns API routes, authentication, authorization, database access, and server-side AI-provider calls. MySQL is the sole application database.

**Do not introduce Cloudflare Workers, D1, Wrangler, or Cloudflare runtime dependencies.** Do not silently replace the selected stack.

For exact dependency versions and scripts, inspect `package.json`. For actual route and module structure, inspect the current source tree instead of assuming paths.

## 4. Product-wide behaviour and engineering expectations

- Authentication is required before users can access private builder areas, projects, account data, or generation features.
- Enforce authentication and record ownership on the server. Hiding frontend routes alone is not access control.
- Keep database credentials, OAuth secrets, SMTP credentials, and AI-provider keys on the server. Never expose them through browser bundles, `VITE_*` variables, API responses, logs, or generated project files.
- Use MySQL as the source of truth for application records.
- Route AI planning, generation, editing, and completion through the shared server-side AI engine. Do not create isolated provider calls that bypass common routing, error handling, and usage accounting.
- Preserve the technology stack selected by the user for each generated project. Explain genuine incompatibilities and ask for a decision rather than silently substituting technologies.
- Use a plan-before-generation workflow: create a clear implementation plan, show it to the user, and wait for approval before generating project files.
- Generation must be staged, resumable, and honest about partial completion. Never claim a project is complete if required files or steps are missing.
- Do not impose an arbitrary fixed file-count limit on generated projects.
- Users must be able to view, copy, and export their project source code on every plan. Do not introduce a source-code paywall.
- Keep generated-project preview execution isolated from the builder application's origin.
- Prefer small, understandable modules and clear responsibilities. Avoid unnecessary abstractions and duplicate implementations.
- Do not perform broad rewrites or delete existing functionality just to make a feature easier to implement. Audit dependencies and callers first.

## 5. Authentication experience

**Status: PLANNED.** The following is the product requirement collected so far. It is not a claim that every provider or screen is already implemented.

### 5.1 Access and login page

When a visitor is not authenticated, show the login experience before allowing access to private application areas. A returning authenticated user should be taken into the application without being asked to log in again, provided their server-side session is valid.

The login page should be simple and display:

- The product's own logo.
- The product's favicon in the browser tab.
- Google sign-in.
- Apple sign-in.
- GitHub sign-in.
- An email sign-in path below the social sign-in options.

Use the final product name, logo assets, and domain only after they have been supplied or confirmed. Do not invent brand assets or production URLs.

### 5.2 Remember the last-used sign-in method

Remember the most recently successful sign-in method for the user. Mark only that provider option with a blue rectangular badge in its top-right corner. The badge must say **LAST USED** in white text.

Update the marker after a successful login through a different method. Do not mark a method as last used merely because it was clicked or an authentication attempt failed.

### 5.3 Email-first sign-in

Below the Google, Apple, and GitHub options, place a centred divider labelled **OR**.

First step:
- Show an email input with placeholder `Enter your email`.
- The placeholder disappears naturally as the user types.
- Validate the email format.
- Keep the Continue button disabled while the email is empty or invalid. Its disabled appearance is grey with dark text.
- When the email is valid, enable the button and show it with a black background and white text.
- Clicking Continue advances to the password step for that email.

Second step:
- Show **Password** as the field label at the top-left.
- Show **Forgot password?** at the top-right.
- Show a password input with placeholder `Enter password`.
- Keep the password concealed by default while typing.
- Keep the Login button disabled while the password is empty. Its disabled appearance is grey with dark text.
- Once a password is entered, enable the button and show a black background with white text.
- Centre the word **Login** inside the button.

Expected journey: login page → enter email → Continue → enter password → Login.

Password recovery is a separate flow and must be documented before its full behaviour is implemented. New-account registration is also a separate flow that still needs requirements.

### 5.4 OAuth provider behaviour and constraints

Google, Apple, and GitHub sign-in must use their real provider authentication flows. Do not build fake provider buttons that merely simulate a successful login.

Provider authorization and consent screens are controlled by the providers. Configure the application name, callback URLs, scopes, and available branding through each provider's official developer settings. Do not promise that provider-owned screens can be freely redesigned or display custom content that the provider does not support.

Request only the permissions needed by the product. Validate OAuth state and any provider-supported nonce/PKCE protections, verify callback responses server-side, and never trust identity details supplied only by the browser.

The production OAuth credentials and callback URLs cannot be finalized until the product domain and provider developer applications are configured.

## 6. How to work on this repository

Before implementing a feature:

1. Read this file, `AGENTS.md`, `README.md`, and the relevant feature guide if one exists.
2. Inspect the current branch, source files, database schema/migrations, API routes, and existing tests related to the feature.
3. Separate verified existing behaviour from planned requirements.
4. Identify what can be reused and what must be replaced. Preserve unrelated working functionality.
5. Explain the intended changes and any unresolved product decisions before making a broad or irreversible change.
6. Implement the feature using the established stack and conventions.
7. Add or update tests for the important success, failure, validation, authorization, and edge cases.
8. Run the relevant checks, including lint and build where applicable.
9. Report exactly what changed, what was tested, what passed or failed, and anything still incomplete.

Do not invent product requirements when details are missing. Ask one focused question when a missing decision blocks correct implementation. For non-blocking details, document a reasonable proposal and clearly label it as a proposal.

## 7. Feature documentation index

Feature-specific guides will be added as their requirements are collected and confirmed. Keep this index updated when a guide is created.

- Authentication and login: planned requirements are captured in Section 5 above. A dedicated `docs/CLAUDE_AUTH.md` guide may expand this into implementation details.
- Technology stack: document the role of each framework and library in a dedicated guide after the stack is reviewed and confirmed.
- Other product features: add one focused guide per feature. Do not create speculative feature specifications or claim unconfirmed functionality.
