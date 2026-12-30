import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_INTEGRATION_CREDIT_PRICES,
  getIntegrationCreditCost,
  getIntegrationCreditPricing,
} from "../billing/integration-pricing.js";

test("integration actions have individual fractional default prices", () => {
  assert.equal(getIntegrationCreditCost("status"), 0.1);
  assert.equal(getIntegrationCreditCost("read_project_file"), 0.1);
  assert.equal(getIntegrationCreditCost("read_multiple_files"), 0.5);
  assert.equal(getIntegrationCreditCost("analyze_project"), 1.5);
  assert.equal(getIntegrationCreditCost("deep_architecture_review"), 2);
  assert.ok(Object.keys(DEFAULT_INTEGRATION_CREDIT_PRICES).length >= 8);
});

test("integration prices can be overridden without changing other action prices", () => {
  const prices = getIntegrationCreditPricing({
    INTEGRATION_CREDIT_PRICES_JSON: JSON.stringify({ read_project_file: 0.25, analyze_project: 1.75 }),
  });
  assert.equal(prices.read_project_file, 0.25);
  assert.equal(prices.analyze_project, 1.75);
  assert.equal(prices.status, 0.1);
});

test("unknown operations and invalid price overrides are rejected", () => {
  assert.throws(() => getIntegrationCreditCost("delete_everything"), { code: "INTEGRATION_PRICE_NOT_CONFIGURED" });
  assert.throws(() => getIntegrationCreditPricing({ INTEGRATION_CREDIT_PRICES_JSON: '{"status":-1}' }));
  assert.throws(() => getIntegrationCreditPricing({ INTEGRATION_CREDIT_PRICES_JSON: '{"unknown":1}' }));
});
