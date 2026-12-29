import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { randomUUID } from "node:crypto";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import mfaRouter from "../routes/mfa.js";

test("account session controls list active devices and revoke only the owner's sessions", async (t) => {
  const pool = getDatabasePool();
  const ownerId = randomUUID();
  const otherOwnerId = randomUUID();
  const ownerEmail = ownerId + "@session-control.test";
  const otherEmail = otherOwnerId + "@session-control.test";
  const currentId = randomUUID();
  const otherSessionId = randomUUID();
  const foreignSessionId = randomUUID();
  await pool.execute(
    "INSERT INTO users (id, email, email_normalized, status) VALUES (?, ?, ?, 'active'), (?, ?, ?, 'active')",
    [ownerId, ownerEmail, ownerEmail, otherOwnerId, otherEmail, otherEmail]);
  const insertSession = (id, userId, hash, agent) => pool.execute(
    "INSERT INTO auth_sessions (id, user_id, token_hash, expires_at, user_agent, ip_address) VALUES (?, ?, ?, DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL 1 DAY), ?, '127.0.0.1')",
    [id, userId, hash, agent]);
  await insertSession(currentId, ownerId, "a".repeat(64), "Current browser");
  await insertSession(otherSessionId, ownerId, "b".repeat(64), "Other browser");
  await insertSession(foreignSessionId, otherOwnerId, "c".repeat(64), "Another account");
  const app = express();
  app.use(express.json());
  app.use((request, _response, next) => {
    request.user = { id: ownerId, session_id: currentId };
    next();
  });
  app.use("/mfa", mfaRouter);
  app.use((error, _request, response, _next) => response.status(error.status || 500).json({ error: error.message, code: error.code }));
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool.execute("DELETE FROM users WHERE id IN (?, ?)", [ownerId, otherOwnerId]);
    await closeDatabasePool();
  });
  const base = "http://127.0.0.1:" + server.address().port + "/mfa/sessions";
  const listedResponse = await fetch(base);
  assert.equal(listedResponse.status, 200);
  const listed = await listedResponse.json();
  assert.equal(listed.sessions.length, 2);
  assert.equal(listed.sessions.filter((session) => session.isCurrent).length, 1);
  assert.equal(listed.sessions.find((session) => session.id === otherSessionId).userAgent, "Other browser");

  const revokeOthers = await fetch(base + "/revoke-others", { method: "POST" });
  assert.equal(revokeOthers.status, 200);
  assert.equal((await revokeOthers.json()).revokedCount, 1);
  const afterOthers = await (await fetch(base)).json();
  assert.deepEqual(afterOthers.sessions.map((session) => session.id), [currentId]);

  const crossOwner = await fetch(base + "/" + foreignSessionId, { method: "DELETE" });
  assert.equal(crossOwner.status, 404);

  const revokeCurrent = await fetch(base + "/" + currentId, { method: "DELETE" });
  assert.equal(revokeCurrent.status, 200);
  assert.match(revokeCurrent.headers.get("set-cookie") || "", /wajeeh_session=.*Max-Age=0/);
  assert.equal((await (await fetch(base)).json()).sessions.length, 0);
});
