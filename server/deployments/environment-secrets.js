import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { getDatabasePool } from "../db.js";

const KEY_ENV = "PROVIDER_CREDENTIALS_ENCRYPTION_KEY";
const KEY_VERSION = 1;

function storageError(message, code = "DEPLOYMENT_SECRET_STORAGE_UNAVAILABLE") {
  return Object.assign(new Error(message), { status: 503, code });
}

function readKey(env = process.env) {
  const value = String(env[KEY_ENV] || "").trim();
  if (!value) throw storageError("Encrypted deployment secrets are not configured. Set PROVIDER_CREDENTIALS_ENCRYPTION_KEY on the Node.js server.");
  let key;
  if (/^[a-f0-9]{64}$/i.test(value)) key = Buffer.from(value, "hex");
  else {
    key = Buffer.from(value, "base64");
    if (key.length !== 32 || key.toString("base64").replace(/=+$/, "") !== value.replace(/=+$/, "")) {
      throw storageError("PROVIDER_CREDENTIALS_ENCRYPTION_KEY must be a 32-byte base64 value or 64-character hexadecimal value.");
    }
  }
  if (key.length !== 32) throw storageError("PROVIDER_CREDENTIALS_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  return key;
}

function associatedData(ownerId, projectId, name, version = KEY_VERSION) {
  return Buffer.from(`wajeeh-ai-builder:deployment-secret:v${version}:${ownerId}:${projectId}:${name}`, "utf8");
}

export function encryptDeploymentSecret(value, ownerId, projectId, name, env = process.env) {
  const cipher = createCipheriv("aes-256-gcm", readKey(env), randomBytes(12));
  const nonce = cipher.getIV();
  cipher.setAAD(associatedData(ownerId, projectId, name));
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return { nonce, ciphertext, authTag: cipher.getAuthTag(), keyVersion: KEY_VERSION };
}

export function decryptDeploymentSecret(record, ownerId, projectId, name, env = process.env) {
  const version = Number(record.key_version ?? record.keyVersion ?? KEY_VERSION);
  if (version !== KEY_VERSION) throw storageError("This deployment secret uses an unsupported encryption-key version.", "DEPLOYMENT_SECRET_VERSION_UNSUPPORTED");
  try {
    const decipher = createDecipheriv("aes-256-gcm", readKey(env), Buffer.from(record.nonce));
    decipher.setAAD(associatedData(ownerId, projectId, name, version));
    decipher.setAuthTag(Buffer.from(record.auth_tag ?? record.authTag));
    return Buffer.concat([decipher.update(Buffer.from(record.ciphertext)), decipher.final()]).toString("utf8");
  } catch (error) {
    if (error.code?.startsWith("DEPLOYMENT_SECRET_")) throw error;
    throw storageError("A saved deployment secret could not be decrypted. Check the server encryption key.", "DEPLOYMENT_SECRET_DECRYPTION_FAILED");
  }
}

export async function listDeploymentSecretMetadata(ownerId, projectId) {
  const [rows] = await getDatabasePool().execute(
    "SELECT secret_name, created_at, updated_at FROM deployment_environment_secrets WHERE owner_id = ? AND project_id = ? ORDER BY secret_name",
    [ownerId, projectId],
  );
  return rows.map((row) => ({ name: row.secret_name, masked: true, createdAt: row.created_at, updatedAt: row.updated_at }));
}

export async function saveDeploymentSecret(ownerId, projectId, name, value) {
  const encrypted = encryptDeploymentSecret(value, ownerId, projectId, name);
  await getDatabasePool().execute(
    `INSERT INTO deployment_environment_secrets
      (id, owner_id, project_id, secret_name, nonce, ciphertext, auth_tag, key_version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE nonce = VALUES(nonce), ciphertext = VALUES(ciphertext),
       auth_tag = VALUES(auth_tag), key_version = VALUES(key_version), updated_at = CURRENT_TIMESTAMP(3)`,
    [randomBytes(16).toString("hex"), ownerId, projectId, name, encrypted.nonce, encrypted.ciphertext, encrypted.authTag, encrypted.keyVersion],
  );
}

export async function deleteDeploymentSecret(ownerId, projectId, name) {
  const [result] = await getDatabasePool().execute(
    "DELETE FROM deployment_environment_secrets WHERE owner_id = ? AND project_id = ? AND secret_name = ?",
    [ownerId, projectId, name],
  );
  return result.affectedRows > 0;
}
