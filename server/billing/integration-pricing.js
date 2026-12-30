const DEFAULT_INTEGRATION_CREDIT_PRICES = Object.freeze({
  status: 0.1,
  list_projects: 0.2,
  get_project: 0.3,
  list_project_files: 0.2,
  read_project_file: 0.1,
  read_multiple_files: 0.5,
  analyze_project: 1.5,
  deep_architecture_review: 2,
});

function parsePriceOverrides(raw) {
  if (!raw) return {};
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("INTEGRATION_CREDIT_PRICES_JSON must be valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("INTEGRATION_CREDIT_PRICES_JSON must be a JSON object.");
  }
  for (const [operation, value] of Object.entries(parsed)) {
    if (!Object.hasOwn(DEFAULT_INTEGRATION_CREDIT_PRICES, operation)) {
      throw new Error(`Unknown integration credit operation: ${operation}`);
    }
    if (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 500) {
      throw new Error(`Integration credit price for ${operation} must be between 0 and 500.`);
    }
  }
  return parsed;
}

export function getIntegrationCreditPricing(env = process.env) {
  const overrides = parsePriceOverrides(env.INTEGRATION_CREDIT_PRICES_JSON);
  return Object.fromEntries(
    Object.entries(DEFAULT_INTEGRATION_CREDIT_PRICES).map(([operation, defaultCredits]) => [
      operation,
      Number(overrides[operation] ?? defaultCredits),
    ]),
  );
}

export function getIntegrationCreditCost(operation, env = process.env) {
  const prices = getIntegrationCreditPricing(env);
  if (!Object.hasOwn(prices, operation)) {
    const error = new Error("This integration action does not have a configured credit price.");
    error.code = "INTEGRATION_PRICE_NOT_CONFIGURED";
    error.status = 400;
    throw error;
  }
  return prices[operation];
}

export { DEFAULT_INTEGRATION_CREDIT_PRICES };
