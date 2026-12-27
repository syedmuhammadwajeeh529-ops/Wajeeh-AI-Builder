# Isolated project build and test runner

The project diagnostics runner can execute a generated Node.js project's npm build and test scripts inside temporary Docker containers. It is **disabled by default**.

## Enable it

The API host must have Docker Engine installed and the `docker` CLI available to the API process. Set:

```env
PROJECT_SANDBOX_ENABLED=true
PROJECT_SANDBOX_IMAGE=node:22-alpine
PROJECT_SANDBOX_TIMEOUT_MS=120000
```

Restart the API server after changing these values. The status endpoint reports whether Docker Engine is reachable.

Do not expose the Docker socket to browsers or end users. Access to a Docker daemon is a highly privileged host capability. Prefer running the API and runner on a dedicated worker host with strict service-level access controls. A serverless deployment without Docker Engine cannot run this feature; it will report the sandbox as unavailable rather than executing project code on the API host.

## What runs

- Node.js projects with a root `package.json` and npm scripts are supported.
- The runner includes up to 500 safe text files and 5 MB of source content.
- `.env*`, common credential files, private-key files, common token patterns, dependency folders, and existing build output folders are excluded.
- Dependencies are installed in a temporary container with network access and npm lifecycle scripts disabled.
- The project's `build` and `test` scripts run in separate containers with network access disabled.
- Containers use a read-only root filesystem, a temporary workspace, no added Linux capabilities, no-new-privileges, a 768 MB memory limit, one CPU, a 96-process limit, and a per-step timeout.
- No application secrets or provider API keys are passed into the containers.
- The temporary workspace is deleted after the run. Build artifacts are not deployed or retained.

The runner currently uses npm. Projects using pnpm or Yarn are reported as unsupported. Dependencies that require install-time lifecycle scripts may not install because scripts are intentionally disabled. The build/test stage has no network access, so tests that depend on external services will fail.

## Run history

Each completed run is stored as an owner- and project-scoped `ProjectDiagnosticsRun` record. The API returns the latest ten runs. Logs are bounded per step; they are intended for diagnosis, not as a permanent artifact store.

Static diagnostics and AI repair proposals remain separate. Static checks do not execute project code. AI repair proposals are reviewed and explicitly applied by the user; applying them creates before-and-after project version snapshots.
