import { Router } from "express";
import { getMessageCreditSummary } from "../credits.js";

const router = Router();

router.get("/me", async (request, response, next) => {
  try {
    const summary = await getMessageCreditSummary(request.user.id);
    return response.json(summary);
  } catch (error) {
    next(error);
  }
});

export default router;
