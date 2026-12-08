import assert from "node:assert/strict";
import test from "node:test";
import {
  buildTotpUri,
  decryptTotpSecret,
  encodeBase32,
  encryptTotpSecret,
  formatTotpSecret,
  generateTotpCode,
  matchingTotpStep,
  verifyTotpCode,
} from "../auth/totp.js";

test("TOTP generation follows RFC 6238 SHA-1 time steps", () => {
  const secret = encodeBase32(Buffer.from("12345678901234567890", "ascii"));
  assert.equal(generateTotpCode(secret, 59_000), "287082");
  assert.equal(verifyTotpCode(secret, "287082", 59_000), true);
  assert.equal(matchingTotpStep(secret, "287082", 59_000), 1);
  assert.equal(verifyTotpCode(secret, "000000", 59_000), false);
});

test("TOTP secrets are encrypted with authenticated encryption", () => {
  const previous = process.env.MFA_ENCRYPTION_KEY;
  process.env.MFA_ENCRYPTION_KEY = "a".repeat(64);
  try {
    const secret = "JBSWY3DPEHPK3PXP";
    const encrypted = encryptTotpSecret(secret);
    assert.notEqual(encrypted, secret);
    assert.equal(decryptTotpSecret(encrypted), secret);
    assert.match(formatTotpSecret(secret), /^.{4} .{4} .{4} .{4}$/);
    assert.match(buildTotpUri({ secret, email: "person@example.com" }), /^otpauth:\/\/totp\//);
  } finally {
    if (previous === undefined) delete process.env.MFA_ENCRYPTION_KEY;
    else process.env.MFA_ENCRYPTION_KEY = previous;
  }
});
