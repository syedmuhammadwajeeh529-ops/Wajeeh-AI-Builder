import assert from "node:assert/strict";
import test from "node:test";
import { domainDnsInstructions, inspectDomainDns, normalizeChallengeHost, normalizeDomain } from "../deployments/domains.js";

test("custom domain normalization accepts DNS names and rejects unsafe or invalid input", () => {
  assert.equal(normalizeDomain("WWW.Example.com."), "www.example.com");
  assert.equal(normalizeDomain("bücher.example"), "xn--bcher-kva.example");
  for (const value of ["", "localhost", "https://example.com", "example.com/path", "-bad.example.com", "bad..example.com", "example.com:443"]) {
    assert.throws(() => normalizeDomain(value), /valid fully qualified domain/);
  }
});

test("Netlify TXT challenge host stays within the requested domain hierarchy", () => {
  assert.equal(normalizeChallengeHost("example.com", "www.example.com"), "netlify-challenge.example.com");
  assert.equal(normalizeChallengeHost("netlify-challenge.example.com", "example.com"), "netlify-challenge.example.com");
  assert.equal(normalizeChallengeHost("example.co.uk", "www.example.co.uk"), "netlify-challenge.example.co.uk");
  assert.throws(() => normalizeChallengeHost("attacker.test", "www.example.com"), { code: "INVALID_CHALLENGE_HOST" });
});

test("DNS instructions distinguish apex and subdomain records and include ownership proof", () => {
  const apex = domainDnsInstructions("example.com", "apex", "https://site.netlify.app", "netlify-challenge.example.com", "challenge");
  assert.equal(apex[0].type, "A");
  assert.equal(apex[0].value, "75.2.60.5");
  assert.equal(apex.at(-1).type, "TXT");
  const subdomain = domainDnsInstructions("www.example.com", "subdomain", "https://site.netlify.app", "netlify-challenge.example.com", "challenge");
  assert.equal(subdomain[0].type, "CNAME");
  assert.equal(subdomain[0].value, "site.netlify.app");
});

test("DNS verification requires the exact TXT challenge and expected hosting target", async () => {
  const resolver = {
    resolveTxt: async () => [["challenge"]],
    resolve4: async () => [],
    resolveCname: async () => ["site.netlify.app."],
  };
  const result = await inspectDomainDns("www.example.com", "subdomain", "site.netlify.app", "netlify-challenge.example.com", "challenge", resolver);
  assert.equal(result.txtVerified, true);
  assert.equal(result.dnsVerified, true);
  const wrongChallenge = await inspectDomainDns("www.example.com", "subdomain", "site.netlify.app", "netlify-challenge.example.com", "wrong", resolver);
  assert.equal(wrongChallenge.txtVerified, false);
});
