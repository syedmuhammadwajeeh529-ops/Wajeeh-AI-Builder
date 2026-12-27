import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import uploadsRouter, { extractUploadText } from "../routes/uploads.js";

test("upload text extraction accepts source text and leaves binary files intact", () => {
  const source = extractUploadText(Buffer.from("const answer = 42;"), "answer.js", "application/javascript");
  assert.equal(source.text, "const answer = 42;");
  assert.equal(source.truncated, false);
  const binary = extractUploadText(Buffer.from([0, 1, 2, 255]), "image.png", "image/png");
  assert.deepEqual(binary, { text: null, truncated: false });
});

test("uploads persist binary content and enforce project and owner isolation", async (t) => {
  const pool = getDatabasePool();
  const owner = randomUUID();
  const otherOwner = randomUUID();
  const project = randomUUID();
  const otherProject = randomUUID();
  const app = express();
  app.use((request, _response, next) => {
    request.user = { id: request.headers["x-test-owner"] || owner };
    next();
  });
  app.use("/uploads", uploadsRouter);
  app.use((error, _request, response, _next) => response.status(error.status || 500).json({ error: error.message }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));

  await pool.execute(
    "INSERT INTO users (id, email, email_normalized, status) VALUES (?, ?, ?, 'active'), (?, ?, ?, 'active')",
    [owner, owner + "@upload.test", owner + "@upload.test", otherOwner, otherOwner + "@upload.test", otherOwner + "@upload.test"],
  );
  await pool.execute(
    "INSERT INTO app_records (id, entity, owner_id, project_id, data) VALUES (?, 'Project', ?, ?, CAST(? AS JSON)), (?, 'Project', ?, ?, CAST(? AS JSON))",
    [project, owner, project, "{}", otherProject, otherOwner, otherProject, "{}"],
  );

  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await pool.execute("DELETE FROM user_uploads WHERE owner_id IN (?, ?)", [owner, otherOwner]);
    await pool.execute("DELETE FROM app_records WHERE owner_id IN (?, ?)", [owner, otherOwner]);
    await pool.execute("DELETE FROM users WHERE id IN (?, ?)", [owner, otherOwner]);
    await closeDatabasePool();
  });

  const base = "http://127.0.0.1:" + server.address().port;
  const upload = async (projectId, content, filename = "notes%20one.txt", who = owner) => {
    const response = await fetch(base + "/uploads?projectId=" + encodeURIComponent(projectId), {
      method: "POST",
      headers: {
        "content-type": "application/octet-stream",
        "x-file-name": filename,
        "x-test-owner": who,
      },
      body: content,
    });
    return { response, body: await response.json() };
  };

  const first = await upload(project, Buffer.from("Project requirements"));
  assert.equal(first.response.status, 201);
  assert.equal(first.body.name, "notes one.txt");
  assert.equal(first.body.textAvailable, true);
  assert.equal(first.body.size, 20);

  const second = await upload(project, Buffer.from([0, 1, 2, 255]), "asset.bin");
  assert.equal(second.response.status, 201);
  assert.equal(second.body.textAvailable, false);

  const download = await fetch(base + "/uploads/" + first.body.id, { headers: { "x-test-owner": owner } });
  assert.equal(download.status, 200);
  assert.equal(download.headers.get("content-type"), "application/octet-stream");
  assert.equal(download.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), Buffer.from("Project requirements"));

  const privateDownload = await fetch(base + "/uploads/" + first.body.id, { headers: { "x-test-owner": otherOwner } });
  assert.equal(privateDownload.status, 404);
  const wrongProject = await upload(otherProject, Buffer.from("not allowed"), "secret.txt", owner);
  assert.equal(wrongProject.response.status, 404);

  const removed = await fetch(base + "/uploads/" + first.body.id, {
    method: "DELETE",
    headers: { "x-test-owner": owner },
  });
  assert.equal(removed.status, 200);
  assert.equal((await fetch(base + "/uploads/" + first.body.id, { headers: { "x-test-owner": owner } })).status, 404);
});
