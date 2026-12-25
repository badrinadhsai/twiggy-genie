import { Router } from "express";
import { validate } from "../middleware/validate.js";
import { menuQuerySchema, restaurantQuerySchema } from "../validators/schemas.js";
import * as restaurantController from "../controllers/restaurantController.js";

export function createRestaurantRouter() {
  const router = Router();
  router.get("/", validate({ query: restaurantQuerySchema }), restaurantController.listRestaurants);
  router.get(
    "/:id/menu",
    validate({ query: menuQuerySchema }),
    restaurantController.getRestaurantMenu,
  );
  router.get("/:id", validate(), restaurantController.getRestaurant);
  return router;
}
