import { Router } from "express";
import { consumeMessageCredit, consumeZipDownload, getMessageCreditSummary, refundMessageCredit } from "../credits.js";

const router = Router();

router.post("/message", async (request, response, next) => {
  try {
    const key = String(request.get("Idempotency-Key") || "").trim();
    const usage = await consumeMessageCredit(request.user.id, key);
    return response.json(usage);
  } catch (error) {
    next(error);
  }
});

router.post("/message/refund", async (request, response, next) => {
  try {
    const key = String(request.get("Idempotency-Key") || "").trim();
    const result = await refundMessageCredit(request.user.id, key);
    return response.json(result);
  } catch (error) {
    next(error);
  }
});

router.post("/zip-download", async (request, response, next) => {
  try {
    const key = String(request.get("Idempotency-Key") || "").trim();
    const usage = await consumeZipDownload(request.user.id, key);
    return response.json(usage);
  } catch (error) {
    next(error);
  }
});

router.get("/me", async (request, response, next) => {
  try {
    const summary = await getMessageCreditSummary(request.user.id);
    return response.json(summary);
  } catch (error) {
    next(error);
  }
});

export default router;
