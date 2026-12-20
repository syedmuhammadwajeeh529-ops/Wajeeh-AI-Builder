import assert from "node:assert/strict";
import test from "node:test";
import { normaliseChanges, normaliseFiles, normaliseResolvedStack, resolvePlannedPath } from "../routes/ai.js";
import { buildFilesPrompt, buildPlanPrompt } from "../../src/lib/ai/prompts.js";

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

test("normaliseResolvedStack requires every structured stack decision", () => {
  const stack = {
    stack_label: "React + Node.js",
    app_type: "Full-stack web app",
    language: "TypeScript",
    framework: "React, Express",
    frontend: "React",
    backend: "Node.js + Express",
    database: "MySQL",
    auth_system: "Sessions",
    styling: "Tailwind CSS",
    deployment: "Docker",
    ignored_field: "not persisted",
  };
  assert.deepEqual(normaliseResolvedStack(stack), {
    stack_label: "React + Node.js",
    app_type: "Full-stack web app",
    language: "TypeScript",
    framework: "React, Express",
    frontend: "React",
    backend: "Node.js + Express",
    database: "MySQL",
    auth_system: "Sessions",
    styling: "Tailwind CSS",
    deployment: "Docker",
  });
  assert.equal(normaliseResolvedStack({ ...stack, database: "" }), null);
  assert.equal(normaliseResolvedStack(null), null);
});

test("normaliseChanges rejects unsafe paths and empty writes", () => {
  assert.deepEqual(normaliseChanges([
    { path: "src/main.js", action: "update", content: "export const ready = true;" },
    { path: "src/main.js", action: "update", content: "duplicate" },
    { path: "../outside.js", action: "create", content: "unsafe" },
    { path: "C:/outside.js", action: "create", content: "unsafe" },
    { path: ".git/config", action: "create", content: "unsafe" },
    { path: "node_modules/pkg/index.js", action: "create", content: "unsafe" },
    { path: ".env", action: "create", content: "SECRET=bad" },
    { path: ".env.production", action: "create", content: "SECRET=bad" },
    { path: ".env.example", action: "create", content: "API_KEY=replace-me" },
    { path: "src/empty.js", action: "create", content: "   " },
    { path: ".env.example", action: "create", content: "API_KEY=replace-me" },
    { path: "README.md", action: "delete", content: "" },
  ]), [
    { path: "src/main.js", action: "update", content: "export const ready = true;" },
    { path: ".env.example", action: "create", content: "API_KEY=replace-me" },
    { path: "README.md", action: "delete", content: "" },
  ]);
});

test("planner and generator prompts require playable games and native runtime scaffolds", () => {
  const planPrompt = buildPlanPrompt({ idea: "Build a 2D platform game with jumping, enemies and levels.", stack: "No stack specified." });
  assert.match(planPrompt, /real playable core loop/);
  assert.match(planPrompt, /Never replace requested gameplay with a promotional landing page/);
  assert.match(planPrompt, /native mobile and desktop apps/i);

  const filesPrompt = buildFilesPrompt({
    projectName: "Platform Game",
    stack: "JavaScript + Canvas",
    architecture: "A playable 2D platform game.",
    allPaths: ["index.html", "src/game.js"],
    batch: [{ path: "src/game.js", purpose: "Playable game loop and controls" }],
  });
  assert.match(filesPrompt, /actual playable mechanics/);
  assert.match(filesPrompt, /not a web page that merely imitates an app/);
});
