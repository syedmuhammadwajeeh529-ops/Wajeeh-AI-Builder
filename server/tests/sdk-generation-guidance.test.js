import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPlanPrompt, buildQuestionsPrompt, buildFilesPrompt } from "../../src/lib/ai/prompts.js";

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

test("Auto planning never asks follow-up questions and Plan planning uses answers", () => {
  const auto = buildPlanPrompt({ idea: "A recipe app", stack: "Python + FastAPI", generationMode: "auto" });
  assert.match(auto, /AUTO MODE: Do not ask follow-up questions/);
  assert.match(auto, /make sensible decisions/i);

  const plan = buildPlanPrompt({
    idea: "A recipe app",
    stack: "Python + FastAPI",
    generationMode: "plan",
    answers: [{ question: "Who is it for?", answer: "Home cooks" }],
  });
  assert.match(plan, /PLAN MODE/);
  assert.match(plan, /Who is it for\?/);
  assert.match(plan, /Home cooks/);
});

test("clarification questions are asked before architecture planning and respect the chosen stack", () => {
  const prompt = buildQuestionsPrompt({ idea: "A booking app for tutors", stack: "Python + Django" });
  assert.match(prompt, /2 to 5 concise, high-impact questions/);
  assert.match(prompt, /do not ask the user to choose it/);
  assert.match(prompt, /Python \+ Django/);
  assert.match(prompt, /Do not propose the project architecture or file plan yet/);
});
\n\ntest("file generation uses previously generated source as bounded consistency context", () => {\n  const prompt = buildFilesPrompt({\n    projectName: "Tasks",\n    stack: "React + Node.js",\n    architecture: "The API exports createTask and listTasks.",\n    allPaths: ["server/tasks.js", "src/Tasks.jsx"],\n    batch: [{ path: "src/Tasks.jsx", purpose: "Task interface" }],\n    referenceFiles: [{ path: "server/tasks.js", content: "export async function createTask() {}\\nexport async function listTasks() {}" }],\n  });\n  assert.match(prompt, /PREVIOUSLY GENERATED FILES/);\n  assert.match(prompt, /server\\/tasks\\.js/);\n  assert.match(prompt, /createTask/);\n  assert.match(prompt, /source of truth/);\n  assert.match(prompt, /Do not duplicate an existing module/);\n});\n