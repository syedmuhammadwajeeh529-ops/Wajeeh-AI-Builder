import assert from "node:assert/strict";
import test from "node:test";
import { validBranch, validRepo, validToken, PUSH_LIMIT, WINDOW_DAYS } from "../routes/github.js";

test("GitHub connection accepts plausible fine-grained tokens and rejects unsafe input", () => {
  assert.equal(validToken("github_pat_" + "a".repeat(40)), true);
  assert.equal(validToken("short"), false);
  assert.equal(validToken("github_pat_" + "a".repeat(40) + "\n"), false);
  assert.equal(validToken(null), false);
});

test("GitHub repository names must be owner/repository pairs", () => {
  assert.equal(validRepo("octocat/hello-world"), true);
  assert.equal(validRepo("owner/repo.name"), true);
  assert.equal(validRepo("https://github.com/owner/repo"), false);
  assert.equal(validRepo("owner"), false);
  assert.equal(validRepo("owner/repo/extra"), false);
});

test("GitHub branch validation rejects traversal and malformed refs", () => {
  assert.equal(validBranch("main"), true);
  assert.equal(validBranch("feature/add-export"), true);
  assert.equal(validBranch("../main"), false);
  assert.equal(validBranch("main..backup"), false);
  assert.equal(validBranch("main/"), false);
  assert.equal(validBranch("feature//branch"), false);
  assert.equal(validBranch(""), false);
});

test("Free GitHub push policy is ten pushes in a rolling seven-day window", () => {
  assert.equal(PUSH_LIMIT, 10);
  assert.equal(WINDOW_DAYS, 7);
});
