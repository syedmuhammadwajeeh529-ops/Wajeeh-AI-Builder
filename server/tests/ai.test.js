import assert from "node:assert/strict";
import test from "node:test";
import { normaliseFiles, normaliseQuestions, planSchema, resolvePlannedPath } from "../routes/ai.js";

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

test("normaliseQuestions returns distinct, bounded clarification questions", () => {
  const questions = normaliseQuestions([
    { id: "audience", question: "Who will use this app?", context: "Shapes roles", suggested_answers: ["Students", "Teams"] },
    { id: "data", question: "What should users save?" },
    { id: "audience", question: "Duplicate question id" },
    { id: "empty", question: "   " },
  ]);
  assert.equal(questions.length, 2);
  assert.equal(questions[0].id, "audience");
  assert.deepEqual(questions[0].suggested_answers, ["Students", "Teams"]);
  assert.equal(questions[1].context, "");
});

test("Plan mode requires clarification answers while Auto can start from the idea", () => {
  const base = { idea: "Build a booking system for local tutors.", stack: "Python + Django" };
  assert.throws(() => planSchema.parse(base), /Plan mode requires answers/);
  assert.equal(planSchema.parse({ ...base, generationMode: "auto" }).generationMode, "auto");
  const planned = planSchema.parse({
    ...base,
    generationMode: "plan",
    answers: [
      { question: "Who uses it?", answer: "Tutors and students" },
      { question: "How are lessons booked?", answer: "Calendar slots" },
    ],
  });
  assert.equal(planned.answers.length, 2);
});
