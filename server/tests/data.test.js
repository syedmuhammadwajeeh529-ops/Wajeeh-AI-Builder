import assert from "node:assert/strict";
import test from "node:test";
import { normaliseProjectFilePath } from "../routes/data.js";

test("normaliseProjectFilePath accepts safe relative project paths", () => {
  assert.equal(normaliseProjectFilePath("src/main.js"), "src/main.js");
  assert.equal(normaliseProjectFilePath(["src", "components", "App.jsx"].join(String.fromCharCode(92))), "src/components/App.jsx");
  assert.equal(normaliseProjectFilePath(".env.example"), ".env.example");
});

test("normaliseProjectFilePath rejects traversal, absolute paths and protected files", () => {
  for (const path of [
    "../outside.js",
    "src/../../outside.js",
    "/etc/passwd",
    ["C:", "secret.txt"].join(String.fromCharCode(92)),
    ".git/config",
    "src/node_modules/pkg/index.js",
    ".env",
    ".env.local",
    ".env.production",
    "src//empty.js",
    "src/./main.js",
  ]) {
    assert.throws(() => normaliseProjectFilePath(path), { code: "INVALID_PROJECT_FILE_PATH" }, path);
  }
});

test("normaliseProjectFilePath enforces bounded path depth and length", () => {
  assert.throws(() => normaliseProjectFilePath("a/".repeat(21) + "file.js"), { code: "INVALID_PROJECT_FILE_PATH" });
  assert.throws(() => normaliseProjectFilePath("a".repeat(241)), { code: "INVALID_PROJECT_FILE_PATH" });
});
