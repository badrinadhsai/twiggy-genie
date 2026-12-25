import { Router } from "express";
import { validate } from "../middleware/validate.js";
import { dishesQuerySchema } from "../validators/schemas.js";
import * as restaurantController from "../controllers/restaurantController.js";

export function createDishRouter() {
  const router = Router();
  router.get("/", validate({ query: dishesQuerySchema }), restaurantController.listDishes);
  router.get("/:id", validate(), restaurantController.getDish);
  return router;
}
