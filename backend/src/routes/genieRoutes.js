import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { genieChatSchema, genieConfirmSchema } from "../validators/schemas.js";
import * as genieController from "../controllers/genieController.js";

export function createGenieRouter() {
  const router = Router();
  // Public, non-secret: lets the page show an honest "not configured" banner.
  router.get("/status", genieController.genieStatus);
  router.post("/chat", requireAuth, validate({ body: genieChatSchema }), genieController.genieChat);
  router.post(
    "/confirm",
    requireAuth,
    validate({ body: genieConfirmSchema }),
    genieController.genieConfirm,
  );
  return router;
}
