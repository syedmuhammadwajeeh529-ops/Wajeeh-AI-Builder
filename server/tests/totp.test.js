import assert from "node:assert/strict";
import test from "node:test";
import {
  createTotpProvisioningUri, decodeBase32, decryptTotpSecret, encodeBase32,
  encryptTotpSecret, generateTotpCode, generateTotpSecret, mfaEncryptionAvailable, verifyTotpCode,
} from "../auth/totp.js";

const env = { AUTH_MFA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64") };

test("Base32 encoding and decoding round-trip bytes", () => {
  const bytes = Buffer.from("Wajeeh MFA");
  assert.deepEqual(decodeBase32(encodeBase32(bytes)), bytes);
});

test("TOTP matches RFC 6238 SHA-1 test vectors", () => {
  const secret = encodeBase32(Buffer.from("12345678901234567890"));
  const timestamps = [59, 1111111109, 1111111111, 1234567890, 2000000000, 20000000000];
  const expected = ["94287082", "07081804", "14050471", "89005924", "69279037", "65353130"];
  timestamps.forEach((seconds, index) => assert.equal(generateTotpCode(secret, seconds * 1000, 8), expected[index]));
});

test("TOTP verification accepts current or adjacent time steps only", () => {
  const secret = generateTotpSecret();
  const now = 1_800_000_000_000;
  assert.match(secret, /^[A-Z2-7]{32}$/);
  assert.equal(verifyTotpCode(secret, generateTotpCode(secret, now), now), true);
  assert.equal(verifyTotpCode(secret, generateTotpCode(secret, now + 30_000), now), true);
  assert.equal(verifyTotpCode(secret, "not-a-code", now), false);
  assert.equal(verifyTotpCode(secret, "12345", now), false);
  assert.equal(verifyTotpCode(secret, generateTotpCode(secret, now + 90_000), now), false);
});

test("TOTP provisioning URI includes issuer, account, and standard parameters", () => {
  const uri = new URL(createTotpProvisioningUri("JBSWY3DPEHPK3PXP", "user@example.test"));
  assert.equal(uri.protocol, "otpauth:");
  assert.equal(uri.hostname, "totp");
  assert.equal(uri.searchParams.get("secret"), "JBSWY3DPEHPK3PXP");
  assert.equal(uri.searchParams.get("issuer"), "Wajeeh AI Builder");
  assert.equal(uri.searchParams.get("digits"), "6");
  assert.equal(uri.searchParams.get("period"), "30");
});

test("TOTP secrets use user-bound authenticated encryption", () => {
  const encrypted = encryptTotpSecret("JBSWY3DPEHPK3PXP", "user-a", env);
  assert.notEqual(encrypted.ciphertext.toString("utf8"), "JBSWY3DPEHPK3PXP");
  assert.equal(decryptTotpSecret(encrypted, "user-a", env), "JBSWY3DPEHPK3PXP");
  assert.throws(() => decryptTotpSecret(encrypted, "user-b", env), { code: "MFA_SECRET_DECRYPTION_FAILED" });
  assert.throws(() => decryptTotpSecret({ ...encrypted, ciphertext: Buffer.from("tampered") }, "user-a", env), {
    code: "MFA_SECRET_DECRYPTION_FAILED",
  });
});

test("MFA encryption configuration is validated before use", () => {
  assert.equal(mfaEncryptionAvailable(env), true);
  assert.equal(mfaEncryptionAvailable({}), false);
  assert.throws(() => encryptTotpSecret("secret", "user-a", {}), { code: "MFA_ENCRYPTION_UNAVAILABLE" });
});
