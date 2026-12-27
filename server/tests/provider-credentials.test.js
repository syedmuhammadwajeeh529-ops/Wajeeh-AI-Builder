import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import { closeDatabasePool, getDatabasePool } from "../db.js";
import credentialsRouter from "../routes/provider-credentials.js";
import { decryptProviderApiKey, encryptProviderApiKey, getUserProviderCredentials } from "../ai/provider-secrets.js";

test("provider credential encryption authenticates both owner and provider identity", () => {
  const env = { PROVIDER_CREDENTIALS_ENCRYPTION_KEY: randomBytes(32).toString("base64") };
  const encrypted = encryptProviderApiKey("sk-provider-secret-123456", "owner-a", "openai", env);
  assert.equal(encrypted.nonce.length, 12);
  assert.equal(encrypted.authTag.length, 16);
  assert.equal(decryptProviderApiKey(encrypted, "owner-a", "openai", env), "sk-provider-secret-123456");
  assert.throws(() => decryptProviderApiKey(encrypted, "owner-b", "openai", env), /could not be decrypted/);
  assert.throws(() => decryptProviderApiKey(encrypted, "owner-a", "openrouter", env), /could not be decrypted/);
  const tampered = { ...encrypted, ciphertext: Buffer.from(encrypted.ciphertext) };
  tampered.ciphertext[0] ^= 1;
  assert.throws(() => decryptProviderApiKey(tampered, "owner-a", "openai", env), /could not be decrypted/);
});

test("provider credential API stores encrypted keys and enforces account isolation", async (t) => {
  const pool = getDatabasePool();
  const originalEncryptionKey = process.env.PROVIDER_CREDENTIALS_ENCRYPTION_KEY;
  const owner = randomUUID();
  const otherOwner = randomUUID();
  process.env.PROVIDER_CREDENTIALS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  const app = express();
  app.use(express.json());
  app.use((request, _response, next) => {
    request.user = { id: request.headers["x-test-owner"] };
    next();
  });
  app.use("/credentials", credentialsRouter);
  app.use((error, _request, response, _next) => {
    response.status(error.status || 500).json({ error: error.message, code: error.code });
  });
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));

  const insertUser = async (id, suffix) => {
    await pool.execute(
      "INSERT INTO users (id, email, email_normalized, full_name, status, email_verified_at) VALUES (?, ?, ?, 'Provider test', 'active', CURRENT_TIMESTAMP(3))",
      [id, `${suffix}@provider-credentials.test`, `${suffix}@provider-credentials.test`],
    );
  };
  await insertUser(owner, randomUUID());
  await insertUser(otherOwner, randomUUID());

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool.execute("DELETE FROM users WHERE id IN (?, ?)", [owner, otherOwner]);
    await closeDatabasePool();
    if (originalEncryptionKey === undefined) delete process.env.PROVIDER_CREDENTIALS_ENCRYPTION_KEY;
    else process.env.PROVIDER_CREDENTIALS_ENCRYPTION_KEY = originalEncryptionKey;
  });

  const call = async (path, method = "GET", body, who = owner) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/credentials${path}`, {
      method,
      headers: { "content-type": "application/json", "x-test-owner": who },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() };
  };

  const initial = await call("/");
  assert.equal(initial.status, 200);
  assert.equal(initial.body.storageAvailable, true);
  assert.equal(initial.body.providers.find((item) => item.providerKey === "openai").userConfigured, false);

  const secret = "sk-openai-private-test-key-123";
  const saved = await call("/openai", "PUT", { apiKey: secret });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.configured, true);

  const [rows] = await pool.execute(
    "SELECT nonce, ciphertext, auth_tag, key_version FROM user_provider_credentials WHERE owner_id = ? AND provider_key = 'openai'",
    [owner],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].nonce.length, 12);
  assert.equal(rows[0].auth_tag.length, 16);
  assert.equal(rows[0].ciphertext.includes(Buffer.from(secret)), false);
  assert.equal(decryptProviderApiKey(rows[0], owner, "openai"), secret);
  assert.equal((await getUserProviderCredentials(owner)).openai, secret);

  const listed = await call("/");
  const openai = listed.body.providers.find((item) => item.providerKey === "openai");
  assert.equal(openai.userConfigured, true);
  assert.equal(JSON.stringify(listed.body).includes(secret), false);

  const otherListed = await call("/", "GET", undefined, otherOwner);
  assert.equal(otherListed.body.providers.find((item) => item.providerKey === "openai").userConfigured, false);
  assert.equal((await call("/unknown", "PUT", { apiKey: secret })).status, 404);
  assert.equal((await call("/openai", "PUT", { apiKey: "short" })).status, 400);

  const removed = await call("/openai", "DELETE");
  assert.equal(removed.status, 200);
  assert.equal(removed.body.removed, true);
  const afterRemoval = await call("/");
  assert.equal(afterRemoval.body.providers.find((item) => item.providerKey === "openai").userConfigured, false);
});
