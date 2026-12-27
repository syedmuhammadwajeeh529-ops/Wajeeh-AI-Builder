import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const DEFAULT_IMAGE = "node:22-alpine";
const MAX_FILES = 500;
const MAX_FILE_BYTES = 512_000;
const MAX_TOTAL_BYTES = 5_000_000;
const MAX_LOG_BYTES = 32_000;
const DEFAULT_STEP_TIMEOUT_MS = 120_000;

function sandboxError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function appendBounded(current, chunk, maxBytes) {
  const value = String(chunk ?? "");
  const remaining = Math.max(0, maxBytes - Buffer.byteLength(current, "utf8"));
  if (!remaining) return current;
  const next = Buffer.from(value, "utf8").subarray(0, remaining).toString("utf8");
  return current + next;
}

export function runCommand(command, args, { timeoutMs = DEFAULT_STEP_TIMEOUT_MS, maxLogBytes = MAX_LOG_BYTES } = {}) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    let child;
    let timer = null;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        ...result,
        stdout,
        stderr,
        timedOut,
        durationMs: Date.now() - startedAt,
      });
    };
    try {
      child = spawn(command, args, { shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      finish({ exitCode: -1, error: error.message });
      return;
    }
    child.stdout.on("data", (chunk) => { stdout = appendBounded(stdout, chunk, maxLogBytes); });
    child.stderr.on("data", (chunk) => { stderr = appendBounded(stderr, chunk, maxLogBytes); });
    child.on("error", (error) => finish({ exitCode: -1, error: error.message }));
    child.on("close", (code, signal) => finish({ exitCode: Number.isInteger(code) ? code : -1, signal }));
    timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    timer.unref?.();
  });
}

function getImage(env) {
  const image = String(env.PROJECT_SANDBOX_IMAGE || DEFAULT_IMAGE).trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9./:_-]{0,180}$/.test(image)) {
    throw sandboxError(503, "SANDBOX_IMAGE_INVALID", "The configured sandbox image name is invalid.");
  }
  return image;
}

function getStepTimeout(env) {
  const value = Number(env.PROJECT_SANDBOX_TIMEOUT_MS || DEFAULT_STEP_TIMEOUT_MS);
  if (!Number.isFinite(value) || value < 10_000) return DEFAULT_STEP_TIMEOUT_MS;
  return Math.min(Math.floor(value), 300_000);
}

export async function getSandboxStatus({ env = process.env, commandRunner = runCommand } = {}) {
  if (env.PROJECT_SANDBOX_ENABLED !== "true") {
    return {
      enabled: false,
      available: false,
      reason: "The isolated runner is disabled. Set PROJECT_SANDBOX_ENABLED=true and configure Docker Engine to enable it.",
      supported: "Node.js projects using npm",
    };
  }
  let image;
  try {
    image = getImage(env);
  } catch (error) {
    return { enabled: true, available: false, reason: error.message, supported: "Node.js projects using npm" };
  }
  const result = await commandRunner("docker", ["info", "--format", "{{.ServerVersion}}"], {
    timeoutMs: 5_000,
    maxLogBytes: 2_000,
  });
  if (result.exitCode !== 0 || result.timedOut) {
    return {
      enabled: true,
      available: false,
      reason: result.error || "Docker Engine is not reachable from the application server.",
      supported: "Node.js projects using npm",
    };
  }
  return {
    enabled: true,
    available: true,
    image,
    dockerVersion: String(result.stdout || "").trim().slice(0, 80),
    reason: null,
    supported: "Node.js projects using npm",
  };
}

function isSafeRelativePath(filePath) {
  const value = String(filePath || "");
  if (!value || value.length > 240 || value.startsWith("/") ||
      /^[A-Za-z]:/.test(value) || value.includes("\\") || value.includes("\0")) return false;
  const parts = value.split("/");
  if ([".git", "node_modules", "dist", "build", "coverage"].includes(parts[0])) return false;
  return parts.every((part) => part && part !== "." && part !== "..");
}

function isSensitiveFile(filePath, content) {
  const name = String(filePath).split("/").pop().toLowerCase();
  if (
    name === ".env" || name.startsWith(".env.") ||
    [".npmrc", ".pypirc", ".netrc", ".git-credentials", "id_rsa", "id_ed25519", "credentials", "credentials.json", "secrets.json", "service-account.json", "service-account-key.json"].includes(name) ||
    /\.(?:pem|key|p12|pfx)$/i.test(name)
  ) return true;
  return /(?:sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/.test(String(content ?? ""));
}

export function prepareSandboxFiles(files) {
  if (!Array.isArray(files) || files.length > MAX_FILES) {
    throw sandboxError(413, "SANDBOX_PROJECT_TOO_LARGE", `Sandbox runs support up to ${MAX_FILES} project files.`);
  }
  const safeFiles = [];
  const seenPaths = new Set();
  let totalBytes = 0;
  let excluded = 0;
  for (const file of files) {
    if (!file || file.kind === "folder" || typeof file.content !== "string") {
      excluded += 1;
      continue;
    }
    const filePath = String(file.path || "");
    const bytes = Buffer.byteLength(file.content, "utf8");
    if (!isSafeRelativePath(filePath) || isSensitiveFile(filePath, file.content) ||
        bytes > MAX_FILE_BYTES || file.content.includes("\0") || seenPaths.has(filePath)) {
      excluded += 1;
      continue;
    }
    if (totalBytes + bytes > MAX_TOTAL_BYTES) {
      throw sandboxError(413, "SANDBOX_PROJECT_TOO_LARGE", "The text files for this project exceed the 5 MB sandbox limit.");
    }
    seenPaths.add(filePath);
    totalBytes += bytes;
    safeFiles.push({ path: filePath, content: file.content });
  }
  return { files: safeFiles, excluded, totalBytes };
}

function dockerArgs({ image, workspace, network, command }) {
  const uid = typeof process.getuid === "function" ? process.getuid() : 10001;
  const gid = typeof process.getgid === "function" ? process.getgid() : 10001;
  return [
    "run", "--rm", "--pull=missing",
    `--network=${network}`,
    "--read-only",
    "--memory=768m",
    "--cpus=1",
    "--pids-limit=96",
    "--ulimit=nofile=1024:1024",
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges",
    "--tmpfs=/tmp:rw,noexec,nosuid,size=64m",
    `--user=${uid}:${gid}`,
    `--volume=${workspace}:/workspace:rw`,
    "--workdir=/workspace",
    "--env=CI=1",
    "--env=HOME=/tmp",
    "--env=NODE_ENV=test",
    "--env=npm_config_cache=/tmp/npm-cache",
    image,
    ...command,
  ];
}

async function executeStep(commandRunner, { image, workspace, network, command, timeoutMs, name }) {
  const result = await commandRunner("docker", dockerArgs({ image, workspace, network, command }), {
    timeoutMs,
    maxLogBytes: MAX_LOG_BYTES,
  });
  const log = [result.stdout, result.stderr].filter(Boolean).join("\n").slice(0, MAX_LOG_BYTES);
  return {
    name,
    status: result.exitCode === 0 && !result.timedOut ? "passed" : "failed",
    exitCode: result.exitCode,
    timedOut: Boolean(result.timedOut),
    durationMs: result.durationMs || 0,
    log,
    error: result.error || null,
  };
}

export async function runNodeProjectChecks({ files, env = process.env, commandRunner = runCommand } = {}) {
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const sandbox = await getSandboxStatus({ env, commandRunner });
  if (!sandbox.available) {
    throw sandboxError(503, "SANDBOX_UNAVAILABLE", sandbox.reason || "The isolated runner is unavailable.");
  }

  const prepared = prepareSandboxFiles(files);
  const packageFile = prepared.files.find((file) => file.path === "package.json");
  if (!packageFile) {
    throw sandboxError(400, "NODE_PACKAGE_JSON_REQUIRED", "This runner currently supports Node.js projects with a root package.json.");
  }
  if (prepared.files.some((file) => file.path === "pnpm-lock.yaml" || file.path === "yarn.lock")) {
    throw sandboxError(400, "UNSUPPORTED_PACKAGE_MANAGER", "This runner currently supports npm lockfiles and npm scripts only.");
  }

  let manifest;
  try {
    manifest = JSON.parse(packageFile.content);
  } catch {
    throw sandboxError(400, "INVALID_PACKAGE_JSON", "The project's package.json is not valid JSON.");
  }
  const scripts = manifest?.scripts && typeof manifest.scripts === "object" ? manifest.scripts : {};
  const hasBuild = typeof scripts.build === "string" && scripts.build.trim();
  const hasTest = typeof scripts.test === "string" && scripts.test.trim();
  if (!hasBuild && !hasTest) {
    return {
      status: "skipped",
      summary: "No build or test scripts are defined in package.json.",
      startedAt,
      completedAt: new Date().toISOString(),
      durationMs: Date.now() - startMs,
      filesIncluded: prepared.files.length,
      filesExcluded: prepared.excluded,
      steps: [],
      image: sandbox.image,
    };
  }

  const workspace = await mkdtemp(path.join(os.tmpdir(), "wajeeh-project-sandbox-"));
  const steps = [];
  const timeoutMs = getStepTimeout(env);
  try {
    for (const file of prepared.files) {
      const destination = path.resolve(workspace, file.path);
      if (!destination.startsWith(workspace + path.sep)) {
        throw sandboxError(400, "UNSAFE_PROJECT_PATH", "A project file path escaped the sandbox workspace.");
      }
      await mkdir(path.dirname(destination), { recursive: true });
      await writeFile(destination, file.content, { encoding: "utf8", mode: 0o600 });
    }

    const hasNpmLock = prepared.files.some((file) =>
      file.path === "package-lock.json" || file.path === "npm-shrinkwrap.json");
    const installCommand = hasNpmLock
      ? ["ci", "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-offline"]
      : ["install", "--package-lock=false", "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-offline"];
    const install = await executeStep(commandRunner, {
      image: sandbox.image,
      workspace,
      network: "bridge",
      command: ["npm", ...installCommand],
      timeoutMs,
      name: "Install dependencies (lifecycle scripts disabled)",
    });
    steps.push(install);
    if (install.status !== "passed") {
      return {
        status: "failed",
        summary: install.timedOut ? "Dependency installation timed out." : "Dependency installation failed.",
        startedAt,
        completedAt: new Date().toISOString(),
        durationMs: Date.now() - startMs,
        filesIncluded: prepared.files.length,
        filesExcluded: prepared.excluded,
        steps,
        image: sandbox.image,
      };
    }

    if (hasBuild) {
      steps.push(await executeStep(commandRunner, {
        image: sandbox.image,
        workspace,
        network: "none",
        command: ["npm", "run", "build"],
        timeoutMs,
        name: "Build (network isolated)",
      }));
    }
    if (hasTest) {
      steps.push(await executeStep(commandRunner, {
        image: sandbox.image,
        workspace,
        network: "none",
        command: ["npm", "test"],
        timeoutMs,
        name: "Tests (network isolated)",
      }));
    }
    const failed = steps.some((step) => step.status === "failed");
    return {
      status: failed ? "failed" : "passed",
      summary: failed ? "One or more project checks failed. Review the step logs." : "All available project checks passed.",
      startedAt,
      completedAt: new Date().toISOString(),
      durationMs: Date.now() - startMs,
      filesIncluded: prepared.files.length,
      filesExcluded: prepared.excluded,
      steps,
      image: sandbox.image,
      networkIsolation: "Dependencies are installed with lifecycle scripts disabled; build and test steps run with network access disabled.",
    };
  } finally {
    await rm(workspace, { recursive: true, force: true }).catch(() => {});
  }
}
