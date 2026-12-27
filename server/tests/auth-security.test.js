import assert from "node:assert/strict";
import test from "node:test";
import { isAllowedRequestOrigin, requireSameOrigin } from "../auth/origin.js";
import { readSessionToken } from "../auth/session.js";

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
