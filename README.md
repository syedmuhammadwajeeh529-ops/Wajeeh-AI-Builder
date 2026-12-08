# Wajeeh AI Builder

A multi-stack AI software builder built with TanStack Start, React 19, JavaScript, and Cloudflare Workers. The goal is to let users describe software, choose and customize its technology stack, approve an architecture and file plan, then generate, inspect, preview, copy, and export the resulting project.

## Current migration status

The repository is being migrated away from Base44 in deliberate stages. The Base44 Vite plugin, injected document scripts, platform-managed error reporting, and Base44-specific deployment naming have been removed in this stage.

**The Base44 SDK is still present temporarily.** Authentication and project persistence still call it. Do not remove the SDK, legacy entity schemas, or remaining Base44 adapter files until their replacements are implemented and wired up. This prevents breaking login and existing project data during the migration.

## Requirements

- Node.js compatible with the versions required by the installed Vite and Cloudflare tooling
- npm

## Local development

```bash
npm install
npm run dev
```

## Data storage setup

See [Cloudflare D1 setup](docs/D1_SETUP.md) before running the app against a deployed Worker. The Worker needs a D1 binding named `DB`, and the SQL migrations in `migrations/` must be applied before login/data loading can complete.

## Quality checks

```bash
npm run lint
npm run build
```

The application uses TanStack Start file-based routes. The HTML document is rendered by `src/routes/__root.jsx`; there is no standalone `index.html`. Cloudflare's Vite plugin runs the server environment in `workerd`.

## Migration principles

- Preserve existing user data and project functionality while replacing platform services.
- Keep provider credentials server-side. Never put secrets in `VITE_*` variables or generated source code.
- Keep AI provider calls on the server through the shared completion engine.
- Do not claim a migration step is complete until its replacement is implemented and checked.
- Generated project files must remain user-owned, viewable, copyable, and exportable without a source-code paywall.
