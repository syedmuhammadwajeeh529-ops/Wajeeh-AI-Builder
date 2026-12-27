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

function fakeSpawn(calls, exitCode = 0) {
  return (_command, args) => {
    calls.push(args);
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    queueMicrotask(() => {
      child.stdout.end("sandbox stage completed\n");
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

test("build and test scripts run in separate network-restricted containers", async () => {
  const calls = [];
  const result = await runProjectBuildTests(fixture, { spawnImpl: fakeSpawn(calls) });
  assert.equal(result.status, "passed");
  assert.deepEqual(result.stages.map((stage) => stage.name), ["install", "build", "test"]);
  assert.equal(calls.length, 3);
  assert.ok(calls[0].includes("--network") && calls[0].includes("bridge"));
  assert.ok(calls[1].includes("--network") && calls[1].includes("none"));
  assert.ok(calls[2].includes("--network") && calls[2].includes("none"));
  for (const args of calls) {
    assert.ok(args.includes("--read-only"));
    assert.ok(args.includes("--cap-drop=ALL"));
    assert.ok(args.includes("--security-opt=no-new-privileges"));
    assert.ok(args.includes("--pids-limit=64"));
  }
  assert.ok(calls[0].includes("--ignore-scripts"));
  assert.ok(calls[1].includes("build"));
  assert.ok(calls[2].includes("test"));
});

test("sandbox reports grouped errors from failed output", async () => {
  const calls = [];
  await assert.rejects(
    () => runProjectBuildTests(fixture, {
      spawnImpl: fakeSpawn(calls, 1),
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
