import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { groupBuildErrors } from "./run-project.js";

const IMAGE = process.env.PROJECT_RUNNER_IMAGE || "node:22-alpine";
const MAX_FILES = 300;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_TOTAL_BYTES = 5 * 1024 * 1024;
const MAX_LOG_BYTES = 96 * 1024;
const MAX_ACTIVE_RUNTIMES = 2;
const runtimes = new Map();
const SECRET_PATTERN = /(?:sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/i;
const EXCLUDED = new Set([".env", ".npmrc", ".pypirc", ".netrc", ".git-credentials", "credentials.json", "secrets.json", "id_rsa", "id_ed25519"]);

function fail(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function runtimeName(ownerId, projectId) {
  const digest = createHash("sha256").update(`${ownerId}: ${projectId}`).digest("hex").slice(0, 24);
  return `wajeeh-runtime-${digest}`;
}

function validateRuntimeFiles(files) {
  if (!Array.isArray(files)) throw fail(400, "PROJECT_RUNTIME_INVALID_FILES", "Project files must be an array.");
  const sourceFiles = files.filter((file) => file && file.kind !== "folder" && typeof file.path === "string");
  if (sourceFiles.length > MAX_FILES) throw fail(400, "PROJECT_RUNTIME_FILE_LIMIT", "The runtime supports up to 300 project files.");
  const included = [];
  const seen = new Set();
  let totalBytes = 0;
  for (const file of sourceFiles) {
    if (seen.has(file.path)) throw fail(400, "PROJECT_RUNTIME_DUPLICATE_PATH", `Duplicate project path: ${file.path}`);
    seen.add(file.path);
    const parts = file.path.split("/");
    const basename = parts.at(-1)?.toLowerCase() || "";
    if (!file.path || file.path.length > 240 || file.path.startsWith("/") || /^[A-Za-z]:/.test(file.path) ||
      file.path.includes("\\\\") || parts.some((part) => !part || part === "." || part === "..")) {
      throw fail(400, "PROJECT_RUNTIME_UNSAFE_PATH", "Project file paths must be safe relative paths.");
    }
    if (parts.some((part) => [".git", "node_modules", ".next"].includes(part.toLowerCase())) ||
      EXCLUDED.has(basename) || basename.startsWith(".env.") || /\\.(?:pem|key|p12|pfx)$/i.test(basename)) continue;
    if (typeof file.content !== "string" || file.content.includes("\0") || SECRET_PATTERN.test(file.content)) continue;
    const bytes = Buffer.byteLength(file.content, "utf8");
    if (bytes > MAX_FILE_BYTES) throw fail(413, "PROJECT_RUNTIME_FILE_TOO_LARGE", `${file.path} exceeds the 1 MB runtime file limit.`);
    totalBytes += bytes;
    if (totalBytes > MAX_TOTAL_BYTES) throw fail(413, "PROJECT_RUNTIME_SIZE_LIMIT", "Project source exceeds the 5 MB runtime limit.");
    included.push({ path: file.path, content: file.content });
  }
  const byPath = new Map(included.map((file) => [file.path, file]));
  const manifest = byPath.get("package.json");
  if (!manifest) throw fail(400, "PROJECT_RUNTIME_UNSUPPORTED_STACK", "The first runtime supports Node.js projects with package.json.");
  let packageJson;
  try { packageJson = JSON.parse(manifest.content); } catch { throw fail(400, "PROJECT_RUNTIME_INVALID_MANIFEST", "package.json is not valid JSON."); }
  const scripts = packageJson?.scripts && typeof packageJson.scripts === "object" ? packageJson.scripts : {};
  const script = typeof scripts.start === "string" && scripts.start.trim() ? "start" :
    typeof scripts.dev === "string" && scripts.dev.trim() ? "dev" : null;
  if (!script) throw fail(400, "PROJECT_RUNTIME_NO_START_SCRIPT", "Add scripts.start or scripts.dev to package.json.");
  if (!byPath.has("package-lock.json") && !byPath.has("npm-shrinkwrap.json")) {
    throw fail(400, "PROJECT_RUNTIME_LOCKFILE_REQUIRED", "A package-lock.json or npm-shrinkwrap.json is required.");
  }
  return { files: included, script, totalBytes };
}

function docker(args, { timeoutMs = 30000, maxBytes = MAX_LOG_BYTES } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let output = "";
    let settled = false;
    const append = (chunk) => {
      const remaining = maxBytes - Buffer.byteLength(output, "utf8");
      if (remaining > 0) output += Buffer.from(chunk).toString("utf8").slice(0, remaining);
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(fail(408, "PROJECT_RUNTIME_TIMEOUT", "The runtime operation exceeded its time limit."));
    }, timeoutMs);
    const finish = (error, code = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(Object.assign(error, { logs: output }));
      else resolve({ code, output });
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.once("error", (error) => finish(error));
    child.once("close", (code) => finish(null, code));
  });
}

async function writeWorkspace(files) {
  const workspace = await mkdtemp(path.join(tmpdir(), "wajeeh-runtime-"));
  try {
    for (const file of files) {
      const destination = path.resolve(workspace, ...file.path.split("/"));
      if (!destination.startsWith(`${workspace}${path.sep}`)) throw fail(400, "PROJECT_RUNTIME_UNSAFE_PATH", "Unsafe project file path.");
      await mkdir(path.dirname(destination), { recursive: true, mode: 0o777 });
      await writeFile(destination, file.content, { encoding: "utf8", mode: 0o666, flag: "wx" });
    }
    await chmod(workspace, 0o777);
    return workspace;
  } catch (error) {
    await rm(workspace, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}

async function stopContainer(containerName) {
  await docker(["rm", "-f", containerName], { timeoutMs: 15000 }).catch(() => {});
}

export async function startProjectRuntime(projectId, ownerId, projectFiles) {
  const validated = validateRuntimeFiles(projectFiles);
  const key = `${ownerId}:${projectId}`;
  const previous = runtimes.get(key);
  if (previous) await stopProjectRuntime(projectId, ownerId);
  if (runtimes.size >= MAX_ACTIVE_RUNTIMES) throw fail(429, "PROJECT_RUNTIME_BUSY", "Two project runtimes are already active. Stop one before starting another.");

  const containerName = runtimeName(ownerId, projectId);
  await stopContainer(containerName);
  const workspace = await writeWorkspace(validated.files);
  const runtimeId = randomUUID();
  let created = false;
  try {
    const create = await docker([
      "run", "-d", "--rm", "--name", containerName, "--network", "bridge",
      "--memory=512m", "--memory-swap=512m", "--cpus=0.75", "--pids-limit=64",
      "--read-only", "--tmpfs=/workspace:rw,exec,nosuid,nodev,size=384m,mode=1777",
      "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=128m", "--cap-drop=ALL",
      "--security-opt=no-new-privileges", "--user=1000:1000", "--ulimit=nofile=256:256",
      "--ulimit=fsize=104857600:104857600", "--workdir=/workspace",
      "--mount", `type=bind,src=${workspace},dst=/input,readonly`,
      "--env=HOME=/tmp", "--env=CI=1", "--env=NODE_ENV=production",
      IMAGE, "sh", "-lc", "cp -R /input/. /workspace/ && touch /workspace/.runner-ready && sleep 86400",
    ], { timeoutMs: 30000 });
    if (create.code !== 0) throw fail(503, "PROJECT_RUNTIME_START_FAILED", "Docker could not create the isolated runtime container.");
    created = true;
    const ready = await docker(["exec", containerName, "sh", "-lc", "until [ -f /workspace/.runner-ready ]; do sleep 0.1; done"], { timeoutMs: 15000 });
    if (ready.code !== 0) throw fail(503, "PROJECT_RUNTIME_PREPARE_FAILED", "The isolated runtime workspace could not be prepared.");
    const install = await docker(["exec", "--user", "1000:1000", containerName, "npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund", "--fetch-retries=1", "--fetch-timeout=30000"], { timeoutMs: 120000 });
    if (install.code !== 0) throw Object.assign(fail(422, "PROJECT_RUNTIME_INSTALL_FAILED", "Dependency installation failed inside the isolated runtime."), { logs: install.output });
    const disconnected = await docker(["network", "disconnect", "bridge", containerName], { timeoutMs: 15000 });
    if (disconnected.code !== 0) throw fail(503, "PROJECT_RUNTIME_NETWORK_ISOLATION_FAILED", "Could not disable network access; the application was not started.");
    const started = await docker(["exec", "-d", "--user", "1000:1000", containerName, "sh", "-lc", `npm run ${validated.script} > /tmp/runtime.log 2>&1; echo $? > /tmp/runtime.exit`], { timeoutMs: 15000 });
    if (started.code !== 0) throw Object.assign(fail(422, "PROJECT_RUNTIME_PROCESS_FAILED", "The application process could not be started."), { logs: started.output });
    const runtime = { runtimeId, containerName, workspace, projectId, ownerId, script: validated.script, startedAt: new Date().toISOString(), filesChecked: validated.files.length, sourceBytes: validated.totalBytes };
    runtimes.set(key, runtime);
    return { runtimeId, status: "starting", script: validated.script, startedAt: runtime.startedAt, filesChecked: runtime.filesChecked, sourceBytes: runtime.sourceBytes };
  } catch (error) {
    if (created) await stopContainer(containerName);
    await rm(workspace, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}

export async function getProjectRuntimeLogs(projectId, ownerId) {
  const runtime = runtimes.get(`${ownerId}:${projectId}`);
  const containerName = runtime?.containerName || runtimeName(ownerId, projectId);
  const inspect = await docker(["inspect", "--format", "{{.State.Status}}", containerName], { timeoutMs: 10000 });
  if (inspect.code !== 0) throw fail(404, "PROJECT_RUNTIME_NOT_FOUND", "No active runtime was found for this project.");
  const result = await docker(["exec", containerName, "sh", "-lc", "cat /tmp/runtime.log 2>/dev/null || true"], { timeoutMs: 15000 });
  const processState = await docker(["exec", containerName, "sh", "-lc", "if [ -f /tmp/runtime.exit ]; then echo exited; else echo running; fi"], { timeoutMs: 10000 });
  const status = processState.code === 0 ? processState.output.trim() : "unknown";
  const logs = result.output.slice(-MAX_LOG_BYTES);
  return {
    runtimeId: runtime?.runtimeId || null,
    status,
    script: runtime?.script || null,
    startedAt: runtime?.startedAt || null,
    logs,
    errorGroups: groupBuildErrors(logs),
  };
}

export async function stopProjectRuntime(projectId, ownerId) {
  const key = `${ownerId}:${projectId}`;
  const runtime = runtimes.get(key);
  const containerName = runtime?.containerName || runtimeName(ownerId, projectId);
  await stopContainer(containerName);
  if (runtime) {
    runtimes.delete(key);
    await rm(runtime.workspace, { recursive: true, force: true }).catch(() => {});
  }
  return { status: "stopped" };
}

export { validateRuntimeFiles, runtimeName };
