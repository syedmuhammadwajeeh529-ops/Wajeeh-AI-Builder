import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import bcrypt from "bcryptjs";
import { createHash, randomUUID } from "node:crypto";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import { encryptTotpSecret, generateTotpCode, generateTotpSecret } from "../auth/totp.js";
import { createMfaLoginChallenge } from "../auth/mfa-challenge.js";
import mfaLoginRouter from "../routes/mfa-login.js";
import authRouter from "../routes/auth.js";

test("MFA login challenge accepts a fresh TOTP once and a recovery code once", async (t) => {
  const pool = getDatabasePool();
  const previousKey = process.env.AUTH_MFA_ENCRYPTION_KEY;
  process.env.AUTH_MFA_ENCRYPTION_KEY = Buffer.alloc(32, 11).toString("base64");
  const userId = randomUUID();
  const email = userId + "@mfa-login.test";
  const secret = generateTotpSecret();
  const encrypted = encryptTotpSecret(secret, userId);
  const password = "mfa-login-test-password";
  const passwordHash = await bcrypt.hash(password, 4);
  const recoveryCode = "A1B2C3D4E5F60718";
  await pool.execute(
    "INSERT INTO users (id, email, email_normalized, password_hash, status, email_verified_at) VALUES (?, ?, ?, ?, 'active', CURRENT_TIMESTAMP(3))",
    [userId, email, email, passwordHash]);
  await pool.execute(
    "INSERT INTO auth_mfa_factors (id, user_id, factor_type, secret_ciphertext, secret_nonce, secret_auth_tag, key_version, verified_at) VALUES (?, ?, 'totp', ?, ?, ?, ?, CURRENT_TIMESTAMP(3))",
    [randomUUID(), userId, encrypted.ciphertext.toString("base64"), encrypted.nonce, encrypted.authTag, encrypted.keyVersion]);
  await pool.execute(
    "INSERT INTO auth_mfa_recovery_codes (id, user_id, code_hash) VALUES (?, ?, ?)",
    [randomUUID(), userId, createHash("sha256").update(recoveryCode).digest("hex")]);
  const app = express();
  app.use(express.json());
  app.use("/auth", authRouter);
  app.use("/mfa", mfaLoginRouter);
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
  const endpoint = "http://127.0.0.1:" + server.address().port + "/mfa/verify";
  const loginResponse = await fetch("http://127.0.0.1:" + server.address().port + "/auth/login", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(loginResponse.status, 200);
  const login = await loginResponse.json();
  assert.equal(login.mfa_required, true);
  assert.equal(typeof login.challengeToken, "string");
  assert.equal(loginResponse.headers.get("set-cookie"), null);

  const totpResponse = await fetch(endpoint, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ challengeToken: login.challengeToken, code: generateTotpCode(secret) }),
  });
  assert.equal(totpResponse.status, 200);
  assert.equal((await totpResponse.json()).success, true);
  assert.match(totpResponse.headers.get("set-cookie") || "", /wajeeh_session=/);

  const replayChallenge = await createMfaLoginChallenge(userId);
  const replayResponse = await fetch(endpoint, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ challengeToken: replayChallenge, code: generateTotpCode(secret) }),
  });
  assert.equal(replayResponse.status, 400);
  assert.equal((await replayResponse.json()).code, "INVALID_MFA_CODE");

  const recoveryChallenge = await createMfaLoginChallenge(userId);
  const recoveryResponse = await fetch(endpoint, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ challengeToken: recoveryChallenge, recoveryCode }),
  });
  assert.equal(recoveryResponse.status, 200);
  const [usedCodes] = await pool.execute(
    "SELECT used_at FROM auth_mfa_recovery_codes WHERE user_id = ?",
    [userId]);
  assert.ok(usedCodes[0].used_at);
});
