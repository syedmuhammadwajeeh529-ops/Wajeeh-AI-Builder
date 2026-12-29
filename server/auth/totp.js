import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const KEY_ENV = "AUTH_MFA_ENCRYPTION_KEY";
const KEY_VERSION = 1;
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const TOTP_PERIOD_SECONDS = 30;
const TOTP_ISSUER = "Wajeeh AI Builder";

function mfaError(message, code = "MFA_ENCRYPTION_UNAVAILABLE") {
  return Object.assign(new Error(message), { status: 503, code });
}

function readEncryptionKey(env = process.env) {
  const value = String(env[KEY_ENV] || "").trim();
  if (!value) throw mfaError("TOTP storage is not configured. Set AUTH_MFA_ENCRYPTION_KEY on the Node.js server.");
  let key;
  if (/^[a-f0-9]{64}$/i.test(value)) key = Buffer.from(value, "hex");
  else {
    key = Buffer.from(value, "base64");
    if (key.length !== 32 || key.toString("base64").replace(/=+$/, "") !== value.replace(/=+$/, "")) {
      throw mfaError("AUTH_MFA_ENCRYPTION_KEY must be a 32-byte base64 value or 64-character hexadecimal value.");
    }
  }
  if (key.length !== 32) throw mfaError("AUTH_MFA_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  return key;
}

function associatedData(userId, version = KEY_VERSION) {
  return Buffer.from("wajeeh-ai-builder:totp-secret:v" + version + ":" + userId, "utf8");
}

export function mfaEncryptionAvailable(env = process.env) {
  try { readEncryptionKey(env); return true; } catch { return false; }
}

export function encodeBase32(input) {
  const bytes = Buffer.from(input);
  let bits = 0, value = 0, output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

export function decodeBase32(input) {
  const normalized = String(input || "").toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  if (!normalized || !/^[A-Z2-7]+$/.test(normalized)) throw new TypeError("Invalid Base32 secret");
  let bits = 0, value = 0;
  const output = [];
  for (const character of normalized) {
    value = (value << 5) | BASE32_ALPHABET.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

export function generateTotpSecret() {
  return encodeBase32(randomBytes(20));
}

export function generateTotpCode(secret, timestamp = Date.now(), digits = 6) {
  if (!Number.isInteger(digits) || digits < 6 || digits > 8) throw new TypeError("TOTP digits must be between 6 and 8");
  const counter = BigInt(Math.floor(timestamp / 1000 / TOTP_PERIOD_SECONDS));
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(counter);
  const digest = createHmac("sha1", decodeBase32(secret)).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % (10 ** digits)).padStart(digits, "0");
}

export function findMatchingTotpStep(secret, suppliedCode, timestamp = Date.now(), window = 1) {
  const code = String(suppliedCode || "").trim();
  if (!/^\d{6}$/.test(code) || !Number.isInteger(window) || window < 0 || window > 2) return null;
  const supplied = Buffer.from(code);
  const currentStep = Math.floor(timestamp / 30_000);
  for (let offset = -window; offset <= window; offset += 1) {
    const step = currentStep + offset;
    const expected = Buffer.from(generateTotpCode(secret, step * 30_000));
    if (expected.length === supplied.length && timingSafeEqual(expected, supplied)) return step;
  }
  return null;
}

export function verifyTotpCode(secret, suppliedCode, timestamp = Date.now(), window = 1) {
  return findMatchingTotpStep(secret, suppliedCode, timestamp, window) !== null;
}

export function createTotpProvisioningUri(secret, accountName) {
  const account = String(accountName || "").trim();
  if (!account) throw new TypeError("An account name is required for TOTP enrollment");
  const label = encodeURIComponent(TOTP_ISSUER + ":" + account);
  const query = new URLSearchParams({ secret, issuer: TOTP_ISSUER, algorithm: "SHA1", digits: "6", period: "30" });
  return "otpauth://totp/" + label + "?" + query.toString();
}

export function encryptTotpSecret(secret, userId, env = process.env) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", readEncryptionKey(env), nonce);
  cipher.setAAD(associatedData(userId));
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return { nonce, ciphertext, authTag: cipher.getAuthTag(), keyVersion: KEY_VERSION };
}

export function decryptTotpSecret(record, userId, env = process.env) {
  const version = Number(record.key_version ?? record.keyVersion ?? KEY_VERSION);
  if (version !== KEY_VERSION) throw mfaError("This TOTP factor uses an unsupported encryption-key version.", "MFA_ENCRYPTION_VERSION_UNSUPPORTED");
  try {
    const decipher = createDecipheriv("aes-256-gcm", readEncryptionKey(env), Buffer.from(record.nonce));
    decipher.setAAD(associatedData(userId, version));
    decipher.setAuthTag(Buffer.from(record.auth_tag ?? record.authTag));
    return Buffer.concat([decipher.update(Buffer.from(record.ciphertext)), decipher.final()]).toString("utf8");
  } catch (error) {
    if (error.code?.startsWith("MFA_ENCRYPTION_")) throw error;
    throw mfaError("The saved TOTP secret could not be decrypted. Check AUTH_MFA_ENCRYPTION_KEY.", "MFA_SECRET_DECRYPTION_FAILED");
  }
}
