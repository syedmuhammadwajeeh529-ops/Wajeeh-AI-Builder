import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import test from "node:test";
import {
  groupBuildErrors,
  runProjectBuildTests,
  safeRelativePath,
  validateProjectFiles,
} from "../diagnostics/run-project.js";

const fixture = [
  { path: "package.json", kind: "file", content: JSON.stringify({ scripts: { build: "vite build", test: "node --test" } }) },
  { path: "package-lock.json", kind: "file", content: JSON.stringify({ name: "fixture", lockfileVersion: 3, packages: { "": { name: "fixture" } } }) },
  { path: "src/main.js", kind: "file", content: "export const answer = 42;" },
];

function fakeSpawn(calls, exitCodes = [0]) {
  return (_command, args) => {
    calls.push(args);
    const exitCode = Array.isArray(exitCodes) ? (exitCodes[calls.length - 1] ?? 0) : exitCodes;
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    queueMicrotask(() => {
      child.stdout.end("sandbox stage completed\\n");
      child.stderr.end("");
      child.emit("close", exitCode);
    });
    return child;
  };
}

test("sandbox paths reject traversal and credential files are excluded", () => {
  assert.equal(safeRelativePath("src/index.js"), true);
  assert.equal(safeRelativePath("../outside.js"), false);
  assert.equal(safeRelativePath("src/../../outside.js"), false);
  assert.equal(safeRelativePath(".env.local"), false);
  assert.equal(safeRelativePath("node_modules/pkg/index.js"), false);
  const validated = validateProjectFiles([
    ...fixture,
    { path: ".env", kind: "file", content: "SECRET=not-for-the-runner" },
    { path: "src/credential.js", kind: "file", content: 'const token = "ghp_123456789012345678901234567890";' },
  ]);
  assert.equal(validated.files.some((file) => file.path === ".env"), false);
  assert.equal(validated.files.some((file) => file.path === "src/credential.js"), false);
  assert.equal(validateProjectFiles([...fixture, ...Array.from({ length: 310 }, (_, index) => ({ path: `folder-${index}`, kind: "folder" }))]).files.length, 3);
  assert.throws(
    () => validateProjectFiles([...fixture, { path: "src/main.js", content: "duplicate" }]),
    (error) => error.code === "PROJECT_RUN_DUPLICATE_PATH",
  );
});

test("sandbox requires a lockfile and at least one supported check", () => {
  assert.throws(
    () => validateProjectFiles([{ path: "package.json", content: JSON.stringify({ scripts: { build: "vite build" } }) }]),
    (error) => error.code === "PROJECT_RUN_LOCKFILE_REQUIRED",
  );
  assert.throws(
    () => validateProjectFiles([
      { path: "package.json", content: "{}" },
      { path: "package-lock.json", content: "{}" },
    ]),
    (error) => error.code === "PROJECT_RUN_NO_CHECKS",
  );
  assert.throws(
    () => validateProjectFiles([{ path: "index.html", content: "<html />" }]),
    (error) => error.code === "PROJECT_RUN_UNSUPPORTED_STACK",
  );
});

test("build and test scripts run after install networking is disconnected", async () => {
  const calls = [];
  const result = await runProjectBuildTests(fixture, { spawnImpl: fakeSpawn(calls) });
  assert.equal(result.status, "passed");
  assert.deepEqual(result.stages.map((stage) => stage.name), ["install", "build", "test"]);
  assert.equal(calls.length, 7);
  assert.ok(calls[0].includes("run") && calls[0].includes("--network") && calls[0].includes("bridge"));
  assert.ok(calls[0].includes("--read-only"));
  assert.ok(calls[0].includes("--cap-drop=ALL"));
  assert.ok(calls[0].includes("--security-opt=no-new-privileges"));
  assert.ok(calls[0].includes("--pids-limit=64"));
  assert.ok(calls[0].some((arg) => String(arg).includes("/workspace:rw,exec")));
  assert.ok(calls[0].some((arg) => String(arg).includes("dst=/input,readonly")));
  assert.ok(calls[1][0] === "exec" && calls[1].some((arg) => String(arg).includes(".runner-ready")));
  assert.ok(calls[2].includes("npm") && calls[2].includes("ci") && calls[2].includes("--ignore-scripts"));
  assert.deepEqual(calls[3].slice(0, 4), ["network", "disconnect", "bridge", calls[3][3]]);
  assert.ok(calls[4].includes("build"));
  assert.ok(calls[5].includes("test"));
  assert.deepEqual(calls[6].slice(0, 2), ["rm", "-f"]);
});

test("sandbox reports grouped errors from failed output", async () => {
  const calls = [];
  await assert.rejects(
    () => runProjectBuildTests(fixture, {
      spawnImpl: fakeSpawn(calls, [0, 0, 1]),
    }),
    (error) => {
      assert.equal(error.code, "PROJECT_RUN_INSTALL_FAILED");
      assert.ok(Array.isArray(error.errorGroups));
      return true;
    },
  );
});

test("build errors are grouped by repeated normalized messages", () => {
  const groups = groupBuildErrors("ERROR src/a.js:12 failed\nERROR src/a.js:18 failed\ninfo: compiling\nFAIL test");
  assert.equal(groups.length, 2);
  assert.equal(groups[0].count, 2);
});
