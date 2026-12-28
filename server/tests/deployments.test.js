import assert from "node:assert/strict";
import test from "node:test";
import { deploymentSchema, profileSchema } from "../routes/deployments.js";

test("deployment profiles validate provider identity and keep config as structured data", () => {
  const result = profileSchema.safeParse({ providerKey: "vercel", name: "Production", config: { teamId: "team-1" } });
  assert.equal(result.success, true);
  assert.equal(result.data.config.teamId, "team-1");
});

test("deployment profiles reject invalid provider keys and unknown fields", () => {
  assert.equal(profileSchema.safeParse({ providerKey: "../bad", name: "Prod", config: {} }).success, false);
  assert.equal(profileSchema.safeParse({ providerKey: "vercel", name: "Prod", token: "secret" }).success, false);
  assert.equal(profileSchema.safeParse({ providerKey: "vercel", name: "Prod", config: { apiKey: "do-not-store" } }).success, false);
});

test("deployment creation accepts optional owned profile and version identifiers only", () => {
  assert.equal(deploymentSchema.safeParse({ profileId: "profile-1", sourceVersionId: "version-1" }).success, true);
  assert.equal(deploymentSchema.safeParse({ unexpected: true }).success, false);
});
