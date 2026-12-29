import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import mfaRouter from "../routes/mfa.js";
import { generateTotpCode } from "../auth/totp.js";

test("TOTP enrollment returns recovery codes once and supports secure disable", async (t) => {
  const pool = getDatabasePool();
  const previousKey = process.env.AUTH_MFA_ENCRYPTION_KEY;
  process.env.AUTH_MFA_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");
  const userId = randomUUID();
  const email = userId + "@mfa-enrollment.test";
  const password = "correct-horse-battery";
  const passwordHash = await bcrypt.hash(password, 4);
  await pool.execute(
    "INSERT INTO users (id, email, email_normalized, password_hash, status, email_verified_at) VALUES (?, ?, ?, ?, 'active', CURRENT_TIMESTAMP(3))",
    [userId, email, email, passwordHash]);
  const app = express();
  app.use(express.json());
  app.use((request, _response, next) => { request.user = { id: userId, email }; next(); });
  app.use("/mfa", mfaRouter);
  app.use((error, _request, response, _next) => response.status(error.status || 500).json({ error: error.message, code: error.code }));
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => {
    if (previousKey === undefined) delete process.env.AUTH_MFA_ENCRYPTION_KEY;
    else process.env.AUTH_MFA_ENCRYPTION_KEY = previousKey;
    await new Promise((resolve) => server.close(resolve));
    await pool.execute("DELETE FROM users WHERE id = ?", [userId]);
    await closeDatabasePool();
  });
  const base = "http://127.0.0.1:" + server.address().port + "/mfa";
  const before = await (await fetch(base + "/status")).json();
  assert.equal(before.totpEnabled, false);
  assert.equal(before.encryptionAvailable, true);
  const setupResponse = await fetch(base + "/setup", { method: "POST" });
  assert.equal(setupResponse.status, 200);
  const setup = await setupResponse.json();
  assert.match(setup.secret, /^[A-Z2-7]{32}$/);
  assert.match(setup.provisioningUri, /^otpauth:\/\/totp\//);
  const enableResponse = await fetch(base + "/enable", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: generateTotpCode(setup.secret) }),
  });
  assert.equal(enableResponse.status, 200);
  const enabled = await enableResponse.json();
  assert.equal(enabled.success, true);
  assert.equal(enabled.recoveryCodes.length, 10);
  assert.equal(new Set(enabled.recoveryCodes).size, 10);
  const after = await (await fetch(base + "/status")).json();
  assert.equal(after.totpEnabled, true);
  assert.equal(after.recoveryCodesRemaining, 10);
  assert.equal("secret" in after, false);
  const disableResponse = await fetch(base + "/disable", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ password, code: generateTotpCode(setup.secret) }),
  });
  assert.equal(disableResponse.status, 200);
  assert.equal((await disableResponse.json()).totpEnabled, false);
  const disabled = await (await fetch(base + "/status")).json();
  assert.equal(disabled.totpEnabled, false);
  assert.equal(disabled.recoveryCodesRemaining, 0);
});
