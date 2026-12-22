import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPlanPrompt, buildFilesPrompt } from "../../src/lib/ai/prompts.js";

test("planning and file generation both receive SDK integration guidance", () => {
  const plan = buildPlanPrompt({ idea: "Task manager", stack: "React + Node.js" });
  const files = buildFilesPrompt({ projectName: "Tasks", stack: "React + Node.js", architecture: "Tasks", allPaths: ["src/app.js"], batch: [{ path: "src/app.js" }] });
  for (const prompt of [plan, files]) {
    assert.match(prompt, /@wajeehcodes\/sdk/);
    assert.match(prompt, /createClient/);
    assert.match(prompt, /entity definitions/i);
    assert.match(prompt, /Preserve the requested language, framework and database/);
    assert.match(prompt, /authenticated builder session/);
  }
});
