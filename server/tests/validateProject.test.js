import assert from "node:assert/strict";
import test from "node:test";
import { validateGeneratedProject } from "../../src/lib/validateProject.js";

test("validates a static browser project and records non-blocking documentation warnings", () => {
  const report = validateGeneratedProject({
    plan: {
      files: [{ path: "index.html" }, { path: "src/app.js" }],
      resolved_stack: { language: "JavaScript", framework: "Vanilla", app_type: "Static Website" },
      previewable: true,
      run_instructions: "Open index.html in a browser.",
    },
    files: [
      { path: "index.html", content: "<html></html>" },
      { path: "src/app.js", content: "console.log('ready')" },
    ],
  });
  assert.equal(report.passed, true, JSON.stringify(report.checks));
  assert.equal(report.checks.find((check) => check.id === "static-preview-entry").status, "passed");
  assert.equal(report.checks.find((check) => check.id === "readme").status, "warning");
});

test("fails a backend project when its required dependency manifest is missing", () => {
  const report = validateGeneratedProject({
    plan: {
      files: [{ path: "main.py" }],
      resolved_stack: { language: "Python", framework: "FastAPI", app_type: "REST API" },
      previewable: false,
      run_instructions: "python main.py",
    },
    files: [{ path: "main.py", content: "print('hello')" }],
  });
  assert.equal(report.passed, false);
  assert.equal(report.checks.find((check) => check.id === "dependency-manifest").status, "failed");
});

test("fails when planned files are missing or duplicate paths exist", () => {
  const report = validateGeneratedProject({
    plan: { files: [{ path: "index.html" }, { path: "src/app.js" }], resolved_stack: {}, previewable: false },
    files: [
      { path: "index.html", content: "<html></html>" },
      { path: "index.html", content: "<html>duplicate</html>" },
    ],
  });
  assert.equal(report.passed, false);
  assert.equal(report.checks.find((check) => check.id === "planned-files").status, "failed");
  assert.equal(report.checks.find((check) => check.id === "unique-paths").status, "failed");
});
