import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  createRequireSessionUser,
  findSessionUser,
  hashToken,
  requireSessionUser,
} from "../auth/session.js";
import { requireAppUser } from "../middleware/requireAppUser.js";

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

function fakePool({ rows = [], failure } = {}) {
  const calls = [];
  return {
    calls,
    async execute(sql, parameters) {
      calls.push({ sql, parameters });
      if (failure) throw failure;
      return sql.startsWith("SELECT") ? [rows] : [{ affectedRows: 1 }];
    },
  };
}

test("requireAppUser is the existing first-party requireSessionUser middleware", () => {
  assert.equal(requireAppUser, requireSessionUser);
});

test("findSessionUser authenticates from cookie, hashes token, and returns database identity", async () => {
  const row = {
    id: "user-a",
    email: "a@example.com",
    full_name: "User A",
    role: "user",
    status: "active",
    preferences: "{\"theme\":\"dark\"}",
    session_id: "session-row-a",
  };
  const pool = fakePool({ rows: [row] });
  const user = await findSessionUser(
    { headers: { cookie: "other=value; wajeeh_session=session-token-a" } },
    () => pool,
  );

  assert.equal(user.id, "user-a");
  assert.equal(user.email, "a@example.com");
  assert.deepEqual(user.preferences, { theme: "dark" });
  assert.deepEqual(user.defaults, { theme: "dark" });
  assert.match(pool.calls[0].sql, /s\.revoked_at IS NULL/);
  assert.match(pool.calls[0].sql, /s\.expires_at > CURRENT_TIMESTAMP\(3\)/);
  assert.match(pool.calls[0].sql, /u\.status = 'active'/);
  assert.deepEqual(pool.calls[0].parameters, [hashToken("session-token-a")]);
  assert.match(pool.calls[1].sql, /SET last_used_at/);
  assert.deepEqual(pool.calls[1].parameters, ["session-row-a"]);
});

test("findSessionUser returns null without a session cookie and skips database access", async () => {
  const pool = fakePool();
  const user = await findSessionUser({ headers: {} }, () => pool);

  assert.equal(user, null);
  assert.equal(pool.calls.length, 0);
});

test("the shared middleware assigns identity for a valid session lookup", async () => {
  const user = { id: "user-a", email: "a@example.com", role: "user" };
  const middleware = createRequireSessionUser(async (request) => {
    assert.match(request.headers.cookie, /wajeeh_session=session-a/);
    return user;
  });
  const request = { headers: { cookie: "wajeeh_session=session-a" } };
  const res = response();
  let nextCalled = false;

  await middleware(request, res, () => { nextCalled = true; });

  assert.equal(nextCalled, true);
  assert.equal(request.user, user);
});

test("missing and Bearer-only credentials are rejected", async (t) => {
  for (const [label, headers] of [
    ["missing cookie", {}],
    ["Bearer only", { authorization: "Bearer legacy-token" }],
  ]) {
    await t.test(label, async () => {
      const middleware = createRequireSessionUser(async () => null);
      const request = { headers };
      const res = response();
      let nextCalled = false;

      await middleware(request, res, () => { nextCalled = true; });

      assert.equal(res.statusCode, 401);
      assert.deepEqual(res.body, { error: "Unauthorized", code: "UNAUTHORIZED" });
      assert.equal(nextCalled, false);
      assert.equal(request.user, undefined);
    });
  }
});

test("no matching record rejects an invalid, expired, revoked, or inactive-user session", async (t) => {
  for (const state of ["invalid", "expired", "revoked", "inactive-user"]) {
    await t.test(state, async () => {
      const pool = fakePool({ rows: [] });
      const user = await findSessionUser(
        { headers: { cookie: "wajeeh_session=candidate-token" } },
        () => pool,
      );

      assert.equal(user, null);
      assert.equal(pool.calls.length, 1);
      assert.match(pool.calls[0].sql, /s\.revoked_at IS NULL/);
      assert.match(pool.calls[0].sql, /s\.expires_at > CURRENT_TIMESTAMP\(3\)/);
      assert.match(pool.calls[0].sql, /u\.status = 'active'/);
    });
  }
});

test("session query errors are forwarded by the shared middleware", async () => {
  const failure = new Error("database unavailable");
  const pool = fakePool({ failure });
  const middleware = createRequireSessionUser((request) => findSessionUser(request, () => pool));
  let forwarded;

  await middleware(
    { headers: { cookie: "wajeeh_session=session-token-a" } },
    response(),
    (error) => { forwarded = error; },
  );

  assert.equal(forwarded, failure);
});

test("data route applies owner scoping using authenticated user identity (architecture check)", async () => {
  const source = await readFile(new URL("../routes/data.js", import.meta.url), "utf8");
  assert.match(source, /const ownerId = String\(request\.user\.id\)/);
  assert.match(source, /const clauses = \["entity = \?", "owner_id = \?"\]/);
});

test("legacy exchange and public health routes remain separately mounted (architecture check)", async () => {
  const [authSource, serverSource] = await Promise.all([
    readFile(new URL("../routes/auth.js", import.meta.url), "utf8"),
    readFile(new URL("../index.js", import.meta.url), "utf8"),
  ]);
  assert.match(authSource, /router\.post\(["']\/legacy-exchange["'],\s*requireBase44User,/);
  assert.match(serverSource, /app\.get\(["']\/api\/health["']/);
  assert.match(serverSource, /app\.get\(["']\/api\/health\/database["']/);
  assert.match(serverSource, /app\.use\(["']\/api\/data["'],\s*requireAppUser,/);
  assert.match(serverSource, /app\.use\(["']\/api\/ai["'],\s*requireAppUser,/);
});
