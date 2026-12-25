import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { placeOrderSchema, previewSchema, simulateSchema } from "../validators/schemas.js";
import * as orderController from "../controllers/orderController.js";

export function createOrderRouter() {
  const router = Router();
  router.use(requireAuth);
  router.post("/preview", validate({ body: previewSchema }), orderController.previewOrder);
  router.post("/", validate({ body: placeOrderSchema }), orderController.placeOrder);
  router.get("/", orderController.listOrders);
  router.get("/:id", validate(), orderController.getOrder);
  router.post("/:id/cancel", validate(), orderController.cancelOrder);
  router.post("/:id/simulate", validate({ body: simulateSchema }), orderController.simulateOrder);
  return router;
}
