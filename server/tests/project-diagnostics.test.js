import assert from "node:assert/strict";
import test from "node:test";
import { analyzeProject } from "../diagnostics/analyze-project.js";

const file = (path, content, kind = "file") => ({ path, content, kind });

test("diagnostics find malformed source, unresolved local imports, unsafe paths, and environment files", () => {
  const result = analyzeProject(
    { previewable: true },
    [
      file("package.json", JSON.stringify({ type: "module", scripts: { dev: "vite" } })),
      file("index.html", "<!doctype html><html><body></body></html>"),
      file("src/main.js", 'import App from "./missing.js";\nexport const broken = ;'),
      file("src/empty.js", ""),
      file(".env", "API_KEY=not-a-real-secret"),
      file("../outside.js", "export const unsafe = true;"),
    ],
  );
  const codes = result.diagnostics.map((item) => item.code);
  assert.ok(codes.includes("SYNTAX_ERROR"));
  assert.ok(codes.includes("MISSING_LOCAL_IMPORT"));
  assert.ok(codes.includes("EMPTY_FILE"));
  assert.ok(codes.includes("ENV_FILE_IN_PROJECT"));
  assert.ok(codes.includes("INVALID_FILE_PATH"));
  assert.equal(result.summary.errors >= 3, true);
  assert.equal(result.summary.warnings >= 2, true);
});

test("diagnostics validate TypeScript and JSON without executing generated code", () => {
  delete globalThis.__diagnosticsShouldNotRun;
  const result = analyzeProject(
    { previewable: false },
    [
      file("package.json", JSON.stringify({ type: "module", scripts: { start: "node src/index.js" }, main: "src/index.js" })),
      file("src/index.ts", 'globalThis.__diagnosticsShouldNotRun = true;\nexport const greeting: string = "hello";'),
      file("src/config.json", '{"valid": true}'),
      file("src/utils/index.js", "export const add = (a, b) => a + b;"),
      file("src/main.js", 'import { add } from "./utils";\nexport const total = add(1, 2);'),
      file("README.md", "# Sample"),
    ],
  );
  assert.equal(result.summary.errors, 0);
  assert.equal(globalThis.__diagnosticsShouldNotRun, undefined);
  assert.ok(result.diagnostics.some((item) => item.code === "SAFE_STATIC_ANALYSIS"));
});

test("diagnostics report malformed JSON and duplicate normalized paths", () => {
  const result = analyzeProject(
    {},
    [
      file("package.json", "{ invalid json"),
      file("src/./app.js", "export const app = true;"),
      file("src/app.js", "export const app = false;"),
    ],
  );
  const codes = result.diagnostics.map((item) => item.code);
  assert.ok(codes.includes("INVALID_PACKAGE_JSON"));
  assert.ok(codes.includes("DUPLICATE_FILE_PATH"));
});
