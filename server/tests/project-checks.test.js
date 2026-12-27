import assert from "node:assert/strict";
import test from "node:test";
import { runProjectChecks } from "../../src/lib/project-checks.js";

test("static website checks resolve local CSS and JavaScript references", () => {
  const result = runProjectChecks(
    { app_type: "Static website", run_instructions: "Open index.html" },
    [
      { path: "index.html", content: '<link rel="stylesheet" href="styles.css"><script src="app.js"></script>' },
      { path: "styles.css", content: "body { color: black; }" },
      { path: "app.js", content: "console.log('ready');" },
      { path: "README.md", content: "# Demo" },
    ],
  );
  assert.equal(result.passed, true);
  assert.equal(result.errorCount, 0);
  assert.equal(result.warningCount, 0);
});

test("static website checks report missing entry files and broken local references", () => {
  const missingEntry = runProjectChecks({ app_type: "Static website" }, [
    { path: "styles.css", content: "body { color: red; }" },
  ]);
  assert.equal(missingEntry.passed, false);
  assert.ok(missingEntry.issues.some((issue) => issue.message.includes("index.html")));

  const brokenReference = runProjectChecks({}, [
    { path: "index.html", content: '<script src="missing.js"></script>' },
  ]);
  assert.ok(brokenReference.issues.some((issue) => issue.message.includes("missing.js")));
});

test("checks reject unsafe and duplicate project paths", () => {
  const result = runProjectChecks({}, [
    { path: "../secret.txt", content: "x" },
    { path: "src/App.js", content: "one" },
    { path: "src/App.js", content: "two" },
  ]);
  assert.ok(result.issues.some((issue) => issue.message.includes("safe relative path")));
  assert.ok(result.issues.some((issue) => issue.message.includes("Duplicate")));
});

test("checks validate package manifests without executing project code", () => {
  const result = runProjectChecks({}, [
    { path: "package.json", content: "{ invalid" },
    { path: "README.md", content: "# App" },
  ]);
  assert.equal(result.passed, false);
  assert.ok(result.issues.some((issue) => issue.message.includes("Invalid package.json")));
});

test("checks return a useful report for an empty project", () => {
  const result = runProjectChecks({}, []);
  assert.equal(result.checkedFiles, 0);
  assert.equal(result.passed, false);
  assert.ok(result.issues.some((issue) => issue.severity === "error"));
});
