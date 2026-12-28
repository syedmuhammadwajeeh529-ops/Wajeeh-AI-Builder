import assert from "node:assert/strict";
import test from "node:test";
import { groupBuildErrors } from "../diagnostics/run-project.js";
import { runtimeName, validateRuntimeFiles } from "../diagnostics/run-runtime.js";

const fixture = [
  { path: "package.json", kind: "file", content: JSON.stringify({ scripts: { start: "node server.js" } }) },
  { path: "package-lock.json", kind: "file", content: JSON.stringify({ name: "fixture", lockfileVersion: 3, packages: { "": { name: "fixture" } } }) },
  { path: "server.js", kind: "file", content: "console.log('runtime ready');" },
];

test("runtime accepts a locked Node project with a start script", () => {
  const validated = validateRuntimeFiles(fixture);
  assert.equal(validated.script, "start");
  assert.equal(validated.files.length, 3);
  assert.equal(validated.totalBytes > 0, true);
});

test("runtime supports dev when start is absent", () => {
  const files = [
    { path: "package.json", content: JSON.stringify({ scripts: { dev: "node server.js" } }) },
    fixture[1],
    fixture[2],
  ];
  assert.equal(validateRuntimeFiles(files).script, "dev");
});

test("runtime rejects missing start scripts and lockfiles", () => {
  assert.throws(
    () => validateRuntimeFiles([{ path: "package.json", content: "{}" }, fixture[1]]),
    (error) => error.code === "PROJECT_RUNTIME_NO_START_SCRIPT",
  );
  assert.throws(
    () => validateRuntimeFiles([fixture[0], fixture[2]]),
    (error) => error.code === "PROJECT_RUNTIME_LOCKFILE_REQUIRED",
  );
});

test("runtime excludes credentials and rejects unsafe or duplicate paths", () => {
  const validated = validateRuntimeFiles([
    ...fixture,
    { path: ".env", content: "API_TOKEN=secret" },
    { path: "private.pem", content: "private key" },
  ]);
  assert.equal(validated.files.some((file) => file.path === ".env"), false);
  assert.equal(validated.files.some((file) => file.path === "private.pem"), false);
  assert.throws(
    () => validateRuntimeFiles([...fixture, { path: "../escape.js", content: "x" }]),
    (error) => error.code === "PROJECT_RUNTIME_UNSUPPORTED_STACK" || error.code === "PROJECT_RUNTIME_UNSAFE_PATH",
  );
  assert.throws(
    () => validateRuntimeFiles([...fixture, { path: "server.js", content: "duplicate" }]),
    (error) => error.code === "PROJECT_RUNTIME_DUPLICATE_PATH",
  );
});

test("runtime container names are deterministic and scoped to owner plus project", () => {
  assert.equal(runtimeName("owner-a", "project-a"), runtimeName("owner-a", "project-a"));
  assert.notEqual(runtimeName("owner-a", "project-a"), runtimeName("owner-b", "project-a"));
  assert.notEqual(runtimeName("owner-a", "project-a"), runtimeName("owner-a", "project-b"));
});

test("runtime error grouping reuses normalized diagnostics grouping", () => {
  const groups = groupBuildErrors("Error: listen failed\nError: listen failed\nserver ready");
  assert.equal(groups.length, 1);
  assert.equal(groups[0].count, 2);
});
