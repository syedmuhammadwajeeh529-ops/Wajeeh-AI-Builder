import { Router } from "express";
import rateLimit from "express-rate-limit";
import { createCheckoutSession } from "../billing/checkout.js";

const router = Router();
const checkoutLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
});

router.post("/", checkoutLimiter, async (request, response, next) => {
  try {
    const result = await createCheckoutSession({
      user: request.user,
      planCode: request.body?.planCode,
      idempotencyKey: request.get("Idempotency-Key"),
    });
    response.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

export default router;
