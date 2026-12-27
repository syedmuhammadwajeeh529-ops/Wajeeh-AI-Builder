import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const MAX_FILES = 300;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_TOTAL_BYTES = 5 * 1024 * 1024;
const MAX_LOG_BYTES = 96 * 1024;
const INSTALL_TIMEOUT_MS = 120_000;
const CHECK_TIMEOUT_MS = 120_000;
const DEFAULT_IMAGE = "node:22-alpine";
const MAX_ACTIVE_RUNS = 2;
let activeRuns = 0;
const EXCLUDED_NAMES = new Set([
  ".npmrc", ".pypirc", ".netrc", ".git-credentials", "credentials",
  "credentials.json", "secrets.json", "service-account.json",
  "service-account-key.json", "id_rsa", "id_ed25519",
]);
const EXCLUDED_DIRS = new Set([".git", "node_modules", ".next", ".turbo", "coverage"]);

const SECRET_MATERIAL = /(?:sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|https?:\/\/[^\/\s:@]+:[^\/\s@]+@|(?:api[_-]?key|access[_-]?token|secret|password)\s*[:=]\s*"[^"]{12,}")/i;

function safeRelativePath(value) {
  if (typeof value !== "string" || !value || value.length > 240 ||
      value.startsWith("/") || /^[A-Za-z]:/.test(value) ||
      value.includes("\\") || value.includes("\0")) return false;
  const parts = value.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) return false;
  if (parts.some((part) => EXCLUDED_DIRS.has(part.toLowerCase()))) return false;
  const basename = parts.at(-1).toLowerCase();
  if (basename === ".env" || basename.startsWith(".env.") || EXCLUDED_NAMES.has(basename)) return false;
  if (/\.(?:pem|key|p12|pfx)$/i.test(basename)) return false;
  return true;
}

function groupBuildErrors(logs) {
  const matches = String(logs || "").split("\n").filter((line) =>
    /(\bERROR\b|error TS\d+|Error:|npm ERR!|Cannot find module|Module not found|failed|FAIL(?:ED)?|AssertionError|SyntaxError|ReferenceError|TypeError)/i.test(line)
  );
  const groups = new Map();
  for (const line of matches) {
    const sample = line.trim().slice(0, 500);
    if (!sample) continue;
    const key = sample.replace(/:\d+(?::\d+)?/g, ":#").replace(/\s+/g, " ");
    const existing = groups.get(key);
    if (existing) existing.count += 1;
    else groups.set(key, { message: sample, count: 1 });
  }
  return [...groups.values()].slice(0, 20);
}

function dockerBaseArgs(containerName, image, workspace) {
  return [
    "run", "-d", "--rm", "--name", containerName,
    "--network", "bridge",
    "--memory=768m", "--memory-swap=768m", "--cpus=1", "--pids-limit=64",
    "--read-only",
    "--tmpfs=/workspace:rw,exec,nosuid,nodev,size=384m,mode=1777",
    "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=128m",
    "--cap-drop=ALL", "--security-opt=no-new-privileges",
    "--user=1000:1000", "--ulimit=nofile=256:256",
    "--ulimit=fsize=104857600:104857600",
    "--workdir=/workspace",
    "--mount", `type=bind,src=${workspace},dst=/input,readonly`,
    "--env=HOME=/tmp", "--env=CI=1", "--env=NODE_ENV=test",
    image, "sh", "-lc", "cp -R /input/. /workspace/ && touch /workspace/.runner-ready && sleep 420",
  ];
}
function runDocker(args, { spawnImpl = spawn, timeoutMs, maxLogBytes = MAX_LOG_BYTES, containerName } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    let output = "";
    let settled = false;
    let timedOut = false;
    const append = (chunk) => {
      if (Buffer.byteLength(output, "utf8") >= maxLogBytes) return;
      const remaining = maxLogBytes - Buffer.byteLength(output, "utf8");
      output += Buffer.from(chunk).toString("utf8").slice(0, remaining);
    };
    const finish = (error, code = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(Object.assign(error, { output }));
      else resolve({ code, output, timedOut });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      if (containerName) {
        try {
          const killer = spawnImpl("docker", ["kill", containerName], { stdio: "ignore", windowsHide: true });
          killer?.once("error", () => undefined);
        } catch (error) {
          append(`Could not stop timed-out sandbox container: ${error.message}\n`);
        }
      }
      child?.kill("SIGKILL");
    }, timeoutMs);
    try {
      child = spawnImpl("docker", args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      child.stdout?.on("data", append);
      child.stderr?.on("data", append);
      child.once("error", (error) => finish(error));
      child.once("close", (code) => finish(null, code));
    } catch (error) {
      finish(error);
    }
  });
}

function validateProjectFiles(files) {
  if (!Array.isArray(files)) {
    throw Object.assign(new Error("Project files must be an array."), { status: 400, code: "PROJECT_RUN_INVALID_FILES" });
  }
  const sourceFiles = files.filter((file) => file && file.kind !== "folder" && typeof file.path === "string");
  if (sourceFiles.length > MAX_FILES) {
    throw Object.assign(new Error(`Projects are limited to \${MAX_FILES} files per sandbox run.`), { status: 400, code: "PROJECT_RUN_FILE_LIMIT" });
  }
  const included = [];
  const seenPaths = new Set();
  let totalBytes = 0;
  for (const file of sourceFiles) {
    if (seenPaths.has(file.path)) {
      throw Object.assign(new Error(`Project contains duplicate file path: \${file.path}`), { status: 400, code: "PROJECT_RUN_DUPLICATE_PATH" });
    }
    seenPaths.add(file.path);
    if (!safeRelativePath(file.path)) continue;
    if (typeof file.content !== "string" || file.content.includes("\0") || SECRET_MATERIAL.test(file.content)) continue;
    const bytes = Buffer.byteLength(file.content, "utf8");
    if (bytes > MAX_FILE_BYTES) {
      throw Object.assign(new Error(`File ${file.path} exceeds the 1 MB sandbox file limit.`), { status: 413, code: "PROJECT_RUN_FILE_TOO_LARGE" });
    }
    totalBytes += bytes;
    if (totalBytes > MAX_TOTAL_BYTES) {
      throw Object.assign(new Error("Project source exceeds the 5 MB sandbox limit."), { status: 413, code: "PROJECT_RUN_SIZE_LIMIT" });
    }
    included.push({ path: file.path, content: file.content });
  }
  const byPath = new Map(included.map((file) => [file.path, file]));
  const manifest = byPath.get("package.json");
  if (!manifest) {
    throw Object.assign(new Error("The sandbox runner currently supports Node.js projects with a package.json file."), { status: 400, code: "PROJECT_RUN_UNSUPPORTED_STACK" });
  }
  let packageJson;
  try { packageJson = JSON.parse(manifest.content); } catch {
    throw Object.assign(new Error("package.json is not valid JSON."), { status: 400, code: "PROJECT_RUN_INVALID_MANIFEST" });
  }
  const scripts = packageJson?.scripts && typeof packageJson.scripts === "object" ? packageJson.scripts : {};
  const hasBuild = typeof scripts.build === "string" && scripts.build.trim().length > 0;
  const hasTest = typeof scripts.test === "string" && scripts.test.trim().length > 0;
  if (!hasBuild && !hasTest) {
    throw Object.assign(new Error("Add a build or test script to package.json before running checks."), { status: 400, code: "PROJECT_RUN_NO_CHECKS" });
  }
  if (!byPath.has("package-lock.json") && !byPath.has("npm-shrinkwrap.json")) {
    throw Object.assign(new Error("A package-lock.json or npm-shrinkwrap.json is required for a reproducible sandbox install."), { status: 400, code: "PROJECT_RUN_LOCKFILE_REQUIRED" });
  }
  return { files: included, hasBuild, hasTest, totalBytes };
}

export async function runProjectBuildTests(projectFiles, options = {}) {
  const validated = validateProjectFiles(projectFiles);
  const image = options.image || process.env.PROJECT_RUNNER_IMAGE || DEFAULT_IMAGE;
  if (typeof image !== "string" || !/^[A-Za-z0-9._/:@-]{1,200}$/.test(image)) {
    throw Object.assign(new Error("PROJECT_RUNNER_IMAGE is invalid."), { status: 503, code: "PROJECT_RUNNER_CONFIG_INVALID" });
  }

  if (activeRuns >= MAX_ACTIVE_RUNS) {
    throw Object.assign(new Error("The project sandbox is busy. Wait for another run to finish."), { status: 429, code: "PROJECT_RUNNER_BUSY" });
  }
  activeRuns += 1;
  let workspace;
  let containerNameForCleanup = null;
  const stages = [];
  let logs = "";
  try {
    workspace = await mkdtemp(path.join(options.tempRoot || tmpdir(), "wajeeh-project-run-"));
    for (const file of validated.files) {
      const destination = path.resolve(workspace, ...file.path.split("/"));
      if (!destination.startsWith(`${workspace}${path.sep}`)) {
        throw Object.assign(new Error("Unsafe project file path."), { status: 400, code: "PROJECT_RUN_UNSAFE_PATH" });
      }
      await mkdir(path.dirname(destination), { recursive: true, mode: 0o777 });
      await writeFile(destination, file.content, { encoding: "utf8", mode: 0o666, flag: "wx" });
      await chmod(path.dirname(destination), 0o777);
    }
    await chmod(workspace, 0o777);

    const containerName = `wajeeh-project-run-${randomUUID()}`;
    containerNameForCleanup = containerName;
    const create = await runDocker(dockerBaseArgs(containerName, image, workspace), {
      ...options,
      timeoutMs: options.installTimeoutMs || INSTALL_TIMEOUT_MS,
      containerName,
    });
    if (create.timedOut || create.code !== 0) {
      throw Object.assign(new Error("Could not start the isolated project container."), {
        status: create.timedOut ? 408 : 503,
        code: create.timedOut ? "PROJECT_RUN_TIMEOUT" : "PROJECT_RUNNER_UNAVAILABLE",
        logs: create.output,
        stages: [{ name: "container", status: create.timedOut ? "timed_out" : "failed" }],
      });
    }
    const ready = await runDocker([
      "exec", containerName, "sh", "-lc",
      "until [ -f /workspace/.runner-ready ]; do sleep 0.1; done",
    ], { ...options, timeoutMs: 15_000, containerName });
    if (ready.timedOut || ready.code !== 0) {
      throw Object.assign(new Error("Could not prepare the bounded sandbox workspace."), {
        status: ready.timedOut ? 408 : 422,
        code: ready.timedOut ? "PROJECT_RUN_TIMEOUT" : "PROJECT_RUN_PREPARE_FAILED",
        logs: ready.output,
        stages: [{ name: "container", status: "passed" }, { name: "prepare", status: "failed" }],
      });
    }

    const install = await runDocker([
      "exec", "--user", "1000:1000", containerName,
      "npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund",
      "--fetch-retries=1", "--fetch-timeout=30000",
    ], { ...options, timeoutMs: options.installTimeoutMs || INSTALL_TIMEOUT_MS, containerName });
    logs += "[Install dependencies]\n" + install.output;
    stages.push({ name: "install", status: install.timedOut ? "timed_out" : install.code === 0 ? "passed" : "failed" });
    if (install.timedOut) {
      throw Object.assign(new Error("Dependency installation exceeded the 2-minute time limit."), { status: 408, code: "PROJECT_RUN_TIMEOUT", logs, stages });
    }
    if (install.code !== 0) {
      throw Object.assign(new Error("Sandbox dependency installation failed."), { status: 422, code: "PROJECT_RUN_INSTALL_FAILED", logs, stages });
    }

    const disconnected = await runDocker(["network", "disconnect", "bridge", containerName], {
      ...options, timeoutMs: 15_000, containerName,
    });
    if (disconnected.timedOut || disconnected.code !== 0) {
      throw Object.assign(new Error("The sandbox network could not be disabled. Build and test scripts were not executed."), {
        status: 503,
        code: "PROJECT_RUN_NETWORK_ISOLATION_FAILED",
        logs: logs + disconnected.output,
        stages: [...stages, { name: "network-isolation", status: "failed" }],
      });
    }

    let checksFailed = false;
    for (const checkName of ["build", "test"]) {
      if (checkName === "build" && !validated.hasBuild) continue;
      if (checkName === "test" && !validated.hasTest) continue;
      const check = await runDocker([
        "exec", "--user", "1000:1000", containerName,
        "npm", "run", checkName,
      ], {
        ...options,
        timeoutMs: options.checkTimeoutMs || CHECK_TIMEOUT_MS,
        maxLogBytes: Math.max(1024, MAX_LOG_BYTES - Buffer.byteLength(logs, "utf8")),
        containerName,
      });
      logs += `\n[${checkName === "build" ? "Build" : "Tests"}]\n` + check.output;
      const status = check.timedOut ? "timed_out" : check.code === 0 ? "passed" : "failed";
      stages.push({ name: checkName, status });
      if (check.timedOut) {
        throw Object.assign(new Error(`${checkName === "build" ? "Build" : "Test"} execution exceeded the 2-minute time limit.`), { status: 408, code: "PROJECT_RUN_TIMEOUT", logs, stages });
      }
      if (check.code !== 0) checksFailed = true;
    }
    if (checksFailed) {
      throw Object.assign(new Error("The project build or tests failed inside the isolated runner."), { status: 422, code: "PROJECT_RUN_CHECKS_FAILED", logs, stages });
    }
    return {
      status: "passed",
      stages,
      logs: logs.slice(-MAX_LOG_BYTES),
      errorGroups: [],
      filesChecked: validated.files.length,
      sourceBytes: validated.totalBytes,
      generatedAt: new Date().toISOString(),
    };
  } catch (error) {
    if (error.code === "ENOENT") {
      throw Object.assign(new Error("The isolated runner is unavailable because Docker is not installed or not accessible to the API process. Generated code was not executed."), { status: 503, code: "PROJECT_RUNNER_UNAVAILABLE" });
    }
    if (error.logs === undefined) error.logs = logs;
    if (error.stages === undefined) error.stages = stages;
    error.errorGroups = groupBuildErrors(error.logs);
    throw error;
  } finally {
    activeRuns -= 1;
    if (containerNameForCleanup) await runDocker(["rm", "-f", containerNameForCleanup], {
      ...options, timeoutMs: 15_000, containerName: containerNameForCleanup,
    }).catch(() => {});
    if (workspace) await rm(workspace, { recursive: true, force: true }).catch(() => {});
  }
}

export { groupBuildErrors, safeRelativePath, validateProjectFiles };
