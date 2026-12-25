import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { cartAddSchema, cartUpdateSchema } from "../validators/schemas.js";
import * as cartController from "../controllers/cartController.js";

export function createCartRouter() {
  const router = Router();
  router.use(requireAuth);
  router.get("/", cartController.getCart);
  router.post("/items", validate({ body: cartAddSchema }), cartController.addCartItem);
  router.patch(
    "/items/:itemId",
    validate({ body: cartUpdateSchema }),
    cartController.updateCartItem,
  );
  router.delete("/items/:itemId", validate(), cartController.removeCartItem);
  router.delete("/", cartController.clearCart);
  return router;
}
