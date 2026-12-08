# Repository Guidance

## Project

Wajeeh AI Builder is a TanStack Start application using React 19 and plain JavaScript. It uses file-based routes, server functions, server routes, server-side rendering, and the Cloudflare Vite plugin.

Read `README.md` before making architectural changes.

## Migration state

This repository is being migrated away from Base44. The Base44 Vite plugin, injected Base44 document scripts, platform-managed error reporting, and Base44-specific deployment naming have been removed.

The Base44 SDK remains temporarily because the current authentication and project data layers still depend on it. The legacy `base44/` entity definitions are also retained as migration references. Do not delete these remaining pieces until equivalent first-party authentication, persistence, authorization, and schema migrations are implemented and verified.

## Key conventions

- Use JavaScript and JSX. Do not introduce TypeScript except generated files owned by framework tooling.
- Routes live in `src/routes/`; server functions live in `src/lib/`; server-only modules use the `.server.js` suffix.
- Keep secrets server-side. Never expose API keys through `VITE_*` variables, browser responses, logs, or generated application files.
- Validate every server-function input with Zod. Server endpoints are public HTTP entry points: authenticate callers and verify record ownership before accessing private data.
- AI project planning, file generation, modification, and text completion must use the shared server-side `runCompletion()` engine.
- Preserve user-selected technology stacks. Explain incompatibilities rather than silently substituting technologies.
- Generation must remain staged and resumable; never report success when planned files are missing.
- Project source code must remain viewable, copyable, and exportable on every plan.
- Keep generated application preview execution isolated from the builder origin.
- Do not introduce a fixed project file-count limit.

## Commands

```bash
npm run dev
npm run lint
npm run build
```

Do not commit generated build output, local secrets, or dependency directories.
