import { Router } from "express";
import { getUsageHistory, getUsageSnapshot } from "../billing/credits.js";

const router = Router();

router.get("/", async (request, response, next) => {
  try {
    const usage = await getUsageSnapshot(request.user.id);
    response.json(usage);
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
