import assert from "node:assert/strict";
import test from "node:test";
import { assertUniqueProjectFilePath, normaliseProjectFilePath, validateProjectFileData } from "../routes/data.js";
import { randomUUID } from "node:crypto";
import { closeDatabasePool, getDatabasePool } from "../db.js";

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

test("project file path uniqueness is case-insensitive within one project", async (t) => {
  const pool = getDatabasePool();
  const userId = randomUUID();
  const projectId = randomUUID();
  const fileId = randomUUID();
  const email = `file-path-${userId}@example.invalid`;
  await pool.execute(
    "INSERT INTO users (id, email, email_normalized, status) VALUES (?, ?, ?, 'active')",
    [userId, email, email],
  );
  await pool.execute(
    "INSERT INTO app_records (id, entity, owner_id, data) VALUES (?, 'Project', ?, CAST(? AS JSON))",
    [projectId, userId, JSON.stringify({ name: "Path test" })],
  );
  await pool.execute(
    "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'ProjectFile', ?, ?, CAST(? AS JSON))",
    [fileId, userId, projectId, JSON.stringify({ path: "src/main.js", content: "" })],
  );
  t.after(async () => {
    await pool.execute("DELETE FROM app_records WHERE owner_id = ?", [userId]);
    await pool.execute("DELETE FROM users WHERE id = ?", [userId]);
    await closeDatabasePool();
  });

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await assert.rejects(
      assertUniqueProjectFilePath(connection, { project_id: projectId, path: "SRC/Main.js" }, userId, "another-file-id"),
      (error) => error.code === "PROJECT_FILE_PATH_EXISTS",
    );
    await connection.rollback();
  } finally {
    connection.release();
  }
});

test("project source files are limited to 512 KB", () => {
  assert.equal(validateProjectFileData({ path: "src/main.js", content: "ok" }).path, "src/main.js");
  assert.throws(
    () => validateProjectFileData({ path: "src/large.js", content: "x".repeat(512_001) }),
    { code: "PROJECT_FILE_TOO_LARGE" },
  );
});
