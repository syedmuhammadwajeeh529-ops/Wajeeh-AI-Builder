import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import { isAllowedRequestOrigin, requireSameOrigin } from "../auth/origin.js";
import { appendSetCookie, consumeAuthTokenOnce, readSessionToken } from "../auth/session.js";
import { decodeCursor } from "../routes/data.js";

const request = ({ method = "POST", origin, host = "builder.example.test", protocol = "https" } = {}) => ({
  method,
  protocol,
  headers: { origin },
  get(name) {
    if (name === "origin") return origin;
    if (name === "host") return host;
    return undefined;
  },
});

test("state-changing browser requests accept only the configured application origin", () => {
  assert.equal(isAllowedRequestOrigin(request({ origin: "https://builder.example.test" })), true);
  assert.equal(isAllowedRequestOrigin(request({ origin: "https://evil.example.test" })), false);
  assert.equal(isAllowedRequestOrigin(request({ origin: "null" })), false);
});

test("origin validation allows non-browser clients without an Origin header", () => {
  assert.equal(isAllowedRequestOrigin(request()), true);
});

test("same-origin middleware rejects foreign unsafe requests and permits safe methods", () => {
  let nextCalled = false;
  const response = {
    statusCode: 200,
    payload: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; },
  };
  requireSameOrigin(request({ origin: "https://evil.example.test" }), response, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(response.statusCode, 403);
  assert.equal(response.payload.code, "CSRF_ORIGIN_MISMATCH");

  const safeResponse = { status: () => safeResponse, json: () => safeResponse };
  requireSameOrigin(request({ method: "GET", origin: "https://evil.example.test" }), safeResponse, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});

test("malformed session cookies are treated as absent instead of throwing", () => {
  assert.equal(readSessionToken({ headers: { cookie: "wajeeh_session=%E0%A4%A" } }), null);
  assert.equal(readSessionToken({ headers: { cookie: "other=value" } }), null);
});

test("session and OAuth cookies can coexist in one response", () => {
  const headers = {};
  const response = {
    getHeader(name) { return headers[name]; },
    setHeader(name, value) { headers[name] = value; },
  };
  appendSetCookie(response, "wajeeh_oauth_state=state; HttpOnly");
  appendSetCookie(response, "wajeeh_session=session; HttpOnly");
  assert.deepEqual(headers["Set-Cookie"], [
    "wajeeh_oauth_state=state; HttpOnly",
    "wajeeh_session=session; HttpOnly",
  ]);
});

test("pagination cursors reject malformed values before building SQL", () => {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const valid = { sort: "created_at", descending: true, value: "2026-12-27T07:00:00.000Z", id: "project-1" };
  assert.deepEqual(decodeCursor(encode(valid)), valid);
  assert.equal(decodeCursor(encode({ ...valid, value: "not-a-date" })), null);
  assert.equal(decodeCursor(encode({ ...valid, descending: "true" })), null);
  assert.equal(decodeCursor(encode({ ...valid, id: "" })), null);
});

test("authentication tokens can only be consumed once under concurrent MySQL requests", async (t) => {
  const pool = getDatabasePool();
  const userId = randomUUID();
  const email = `auth-token-${userId}@example.test`;
  const validId = randomUUID();
  const expiredId = randomUUID();
  const exhaustedId = randomUUID();

  await pool.execute(
    "INSERT INTO users (id, email, email_normalized, status) VALUES (?, ?, ?, 'active')",
    [userId, email, email],
  );
  await pool.execute(
    `INSERT INTO auth_tokens (id, user_id, token_type, token_hash, expires_at)
     VALUES (?, ?, 'reset_password', ?, DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL 10 MINUTE))`,
    [validId, userId, "a".repeat(64)],
  );
  await pool.execute(
    `INSERT INTO auth_tokens (id, user_id, token_type, token_hash, expires_at)
     VALUES (?, ?, 'reset_password', ?, DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL 1 MINUTE))`,
    [expiredId, userId, "b".repeat(64)],
  );
  await pool.execute(
    `INSERT INTO auth_tokens (id, user_id, token_type, token_hash, expires_at, attempts)
     VALUES (?, ?, 'reset_password', ?, DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL 10 MINUTE), 5)`,
    [exhaustedId, userId, "c".repeat(64)],
  );

  t.after(async () => {
    await pool.execute("DELETE FROM users WHERE id = ?", [userId]);
    await closeDatabasePool();
  });

  const attempts = await Promise.all(
    Array.from({ length: 8 }, () => consumeAuthTokenOnce(pool, validId)),
  );
  assert.equal(attempts.filter(Boolean).length, 1);
  assert.equal(attempts.filter((value) => !value).length, 7);
  assert.equal(await consumeAuthTokenOnce(pool, expiredId), false);
  assert.equal(await consumeAuthTokenOnce(pool, exhaustedId), false);
});
