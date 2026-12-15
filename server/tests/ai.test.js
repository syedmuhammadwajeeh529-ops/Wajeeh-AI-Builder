import assert from "node:assert/strict";
import test from "node:test";
import { normaliseFiles, resolvePlannedPath } from "../routes/ai.js";

test("normaliseFiles cleans paths, removes duplicates and blocks traversal", () => {
  const files = normaliseFiles([
    { path: "./src\\main.js", language: "javascript", purpose: "entry" },
    { path: "src/main.js", language: "javascript" },
    { path: "../secrets.env" },
    { path: "src/../secrets.env" },
    { path: "/styles/main.css" },
    { path: "C:/outside/secret.txt" },
    { path: "node_modules/pkg/index.js" },
    { path: "src/file..js" },
  ]);

  assert.deepEqual(files, [
    { path: "src/main.js", language: "javascript", purpose: "entry" },
    { path: "styles/main.css", language: "", purpose: "" },
    { path: "src/file..js", language: "", purpose: "" },
  ]);
});

test("resolvePlannedPath accepts only a path in the planned batch", () => {
  const batch = [{ path: "src/main.js" }, { path: "README.md" }];
  assert.equal(resolvePlannedPath("src/main.js", batch), "src/main.js");
  assert.equal(resolvePlannedPath("generated/src/main.js", batch), "src/main.js");
  assert.equal(resolvePlannedPath("README.md", batch), "README.md");
  assert.equal(resolvePlannedPath("server/secret.js", batch), null);

  const ambiguous = [{ path: "src/index.js" }, { path: "test/index.js" }];
  assert.equal(resolvePlannedPath("index.js", ambiguous), null);
  assert.equal(resolvePlannedPath("test/index.js", ambiguous), "test/index.js");
});
