import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { getDatabasePool } from "../db.js";

const ENCRYPTION_KEY_ENV = "PROVIDER_CREDENTIALS_ENCRYPTION_KEY";
const KEY_VERSION = 1;

function failure(message, status = 503, code = "PROVIDER_CREDENTIAL_STORAGE_UNAVAILABLE") {
  return Object.assign(new Error(message), { status, code });
}

function readEncryptionKey(env = process.env) {
  const value = String(env[ENCRYPTION_KEY_ENV] || "").trim();
  if (!value) {
    throw failure("Encrypted provider credentials are not configured. Set PROVIDER_CREDENTIALS_ENCRYPTION_KEY on the Node.js server.");
  }
  let key;
  if (/^[a-f0-9]{64}$/i.test(value)) key = Buffer.from(value, "hex");
  else {
    key = Buffer.from(value, "base64");
    if (key.length !== 32 || key.toString("base64").replace(/=+$/, "") !== value.replace(/=+$/, "")) {
      throw failure("PROVIDER_CREDENTIALS_ENCRYPTION_KEY must be a 32-byte base64 value or 64-character hexadecimal value.");
    }
  }
  if (key.length !== 32) {
    throw failure("PROVIDER_CREDENTIALS_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  }
  return key;
}

export function providerCredentialEncryptionAvailable(env = process.env) {
  try {
    readEncryptionKey(env);
    return true;
  } catch {
    return false;
  }
}

function aad(ownerId, providerKey, version = KEY_VERSION) {
  return Buffer.from(`wajeeh-ai-builder:user-provider-credential:v${version}:${ownerId}:${providerKey}`, "utf8");
}

export function encryptProviderApiKey(apiKey, ownerId, providerKey, env = process.env) {
  const key = readEncryptionKey(env);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(aad(ownerId, providerKey));
  const ciphertext = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
  return { nonce, ciphertext, authTag: cipher.getAuthTag(), keyVersion: KEY_VERSION };
}

export function decryptProviderApiKey(record, ownerId, providerKey, env = process.env) {
  if (Number(record.key_version ?? record.keyVersion ?? KEY_VERSION) !== KEY_VERSION) {
    throw failure("This provider credential uses an unsupported encryption-key version.", 503, "PROVIDER_CREDENTIAL_VERSION_UNSUPPORTED");
  }
  try {
    const key = readEncryptionKey(env);
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(record.nonce));
    decipher.setAAD(aad(ownerId, providerKey));
    decipher.setAuthTag(Buffer.from(record.auth_tag ?? record.authTag));
    return Buffer.concat([
      decipher.update(Buffer.from(record.ciphertext)),
      decipher.final(),
    ]).toString("utf8");
  } catch (error) {
    if (error.code === "PROVIDER_CREDENTIAL_STORAGE_UNAVAILABLE" || error.code === "PROVIDER_CREDENTIAL_VERSION_UNSUPPORTED") throw error;
    throw failure("A saved provider credential could not be decrypted. Check the server encryption key.", 503, "PROVIDER_CREDENTIAL_DECRYPTION_FAILED");
  }
}

export async function saveUserProviderCredential(ownerId, providerKey, apiKey) {
  const encrypted = encryptProviderApiKey(apiKey, ownerId, providerKey);
  await getDatabasePool().execute(
    `INSERT INTO user_provider_credentials
      (owner_id, provider_key, nonce, ciphertext, auth_tag, key_version)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE nonce = VALUES(nonce), ciphertext = VALUES(ciphertext),
       auth_tag = VALUES(auth_tag), key_version = VALUES(key_version), updated_at = CURRENT_TIMESTAMP(3)`,
    [ownerId, providerKey, encrypted.nonce, encrypted.ciphertext, encrypted.authTag, encrypted.keyVersion],
  );
}

export async function deleteUserProviderCredential(ownerId, providerKey) {
  const [result] = await getDatabasePool().execute(
    "DELETE FROM user_provider_credentials WHERE owner_id = ? AND provider_key = ?",
    [ownerId, providerKey],
  );
  return result.affectedRows > 0;
}

export async function listUserProviderCredentialStatuses(ownerId) {
  const [rows] = await getDatabasePool().execute(
    "SELECT provider_key, updated_at FROM user_provider_credentials WHERE owner_id = ? ORDER BY provider_key",
    [ownerId],
  );
  return rows;
}

export async function getUserProviderCredentials(ownerId) {
  const [rows] = await getDatabasePool().execute(
    "SELECT provider_key, nonce, ciphertext, auth_tag, key_version FROM user_provider_credentials WHERE owner_id = ?",
    [ownerId],
  );
  return Object.fromEntries(rows.map((row) => [
    row.provider_key,
    decryptProviderApiKey(row, ownerId, row.provider_key),
  ]));
}
