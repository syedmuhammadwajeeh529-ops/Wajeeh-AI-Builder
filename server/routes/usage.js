import { Router } from "express";
import { getUsageHistory, getUsageSnapshot } from "../billing/credits.js";
import { getIntegrationCreditPricing } from "../billing/integration-pricing.js";

const router = Router();

router.get("/", async (request, response, next) => {
  try {
    const usage = await getUsageSnapshot(request.user.id);
    response.json(usage);
  } catch (error) {
    next(error);
  }
});

router.get("/integration-pricing", (_request, response, next) => {
  try {
    response.json({ prices: getIntegrationCreditPricing(), currency: "credits", precision: 2 });
  } catch (error) {
    next(error);
  }
});

router.get("/history", async (request, response, next) => {
  try {
    const items = await getUsageHistory(request.user.id, request.query.limit);
    response.json({ items });
  } catch (error) {
    next(error);
  }
});

export default router;
