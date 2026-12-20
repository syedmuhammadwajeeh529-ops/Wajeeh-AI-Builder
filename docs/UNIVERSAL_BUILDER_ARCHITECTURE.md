# Universal Builder Architecture

## Product direction

Wajeeh AI Builder is a universal software creation workspace. Users describe what they want to make; they are not required to know programming languages, frameworks, engines, databases, or deployment platforms.

Technology selection has two modes:

- **Automatic (default):** the planner infers the product category and selects a suitable, compatible stack.
- **Manual:** the user explicitly chooses a preset or specifies a custom stack. Explicit choices are constraints and must not be silently replaced.

## Product categories

The planner should distinguish at least:

- Static websites
- Full-stack web applications
- REST/GraphQL APIs and backend services
- Native mobile applications
- Desktop applications
- Browser games
- Native/desktop games
- CLI tools
- Other software, with a reasoned architecture

A category is not a framework. The planner must first understand the product and its runtime requirements, then choose a stack.

## Modes

### Discuss

A conversational discovery mode. It clarifies goals, audience, gameplay or workflows, data, integrations, platforms, constraints, and acceptance criteria. It must not create project files or start generation.

### Plan

A structured architecture mode. It produces a reviewable plan containing product type, target platforms, selected stack, runtime model, backend/database needs, major features, project structure, dependencies, preview/test strategy, assumptions, risks, and build steps. Users can revise the plan before approval.

### Build

Build starts only after a plan is approved. The engine should implement in observable stages: scaffold, generate files, install/resolve dependencies in an isolated environment, run static checks/build/tests, repair failures, and prepare an honest preview/report. Do not equate generated source files with a successfully running application.

## Preview and execution

Preview capability is runtime-specific:

- Browser-native HTML/JS and supported web apps can run in a sandboxed browser preview.
- Server-backed web apps require an isolated server runtime and a proxied preview URL.
- Browser games should be playable in the preview.
- Native mobile and desktop applications require build/device/emulator workflows; do not label an iframe as a native preview.
- Desktop/native game previews require an appropriate isolated execution environment. When that is unavailable, provide build artifacts or clear local run instructions and state the limitation.

Never execute untrusted generated code on the main application server. Runtime execution must be isolated, resource-limited, time-limited, and cleaned up.

## Generation verification

The current generation pipeline performs structural checks after file generation: planned-file completeness, duplicate paths, empty files, README presence, stack-specific dependency manifests, run instructions, and the static preview entry point. These checks are stored with the project and surfaced in the workspace.

Structural checks do not prove that a project executes successfully. Dependency installation, test execution, compilation, server-backed previews, and native mobile/desktop builds require a separate isolated runner. Never label a project as runtime-tested until that runner has actually completed the relevant commands.

## Export

The user can download a complete ZIP containing the project source, manifests, configuration, documentation, and generated text assets. The Free plan allows 50 successful ZIP downloads per billing month. The limit must be enforced server-side and counted atomically; browser localStorage is not authoritative.

## Free plan limits

- 25 daily message credits, resetting at 00:00 UTC.
- 625 monthly message credits.
- 400 monthly integration credits.
- 50 successful ZIP downloads per month.
- 25 active projects maximum. Deleting a project frees its slot.
- One simultaneous generation at a time; a second build is rejected until the current generation finishes. Stale generation records are recovered after two hours.

Daily and monthly message balances are independent gates. A daily reset must never restore an exhausted monthly balance. If either the daily or monthly message balance is exhausted, the user may continue typing a draft, but sending must be blocked and an upgrade prompt shown. The backend must reject requests even if a client bypasses the UI.

## Engineering principles

1. Preserve the existing React/Vite/TanStack frontend, Express backend, MySQL persistence, authentication, editor, file explorer, version history, and provider abstraction unless an evidence-based reason requires a change.
2. Keep provider credentials and all credit accounting on the server.
3. Treat the planner's resolved stack as canonical project metadata. File generation and later edits must receive that exact resolved stack, not the original empty "automatic" selection.
4. Use explicit, validated structured output for plans.
5. Validate generated paths and reject traversal, unsafe paths, and unexpected files.
6. Add migrations instead of editing migrations that may already have run in production.
7. Build and test each phase on a feature branch before merging to main.
8. Report what was actually tested. Never claim a project was executed or verified when only source generation completed.

## Delivery phases

1. Automatic/manual architecture selection and persisted resolved stack.
2. Discuss, Plan, and Build mode UX and state transitions.
3. Game-specific planning, generation, and playable browser-game preview.
4. Native mobile and desktop project templates plus build workflows.
5. Isolated execution and runtime-aware previews.
6. Server-enforced daily/monthly message credit accounting.
7. Server-enforced monthly ZIP download accounting and active-project/concurrent-generation limits.
8. Server-enforced monthly integration credit accounting.
9. End-to-end tests, security hardening, observability, and deployment checks.
