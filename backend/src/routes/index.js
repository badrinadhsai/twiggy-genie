import { Router } from "express";
import { createHealthRouter } from "./healthRoutes.js";
import { createAuthRouter } from "./authRoutes.js";
import { createProfileRouter } from "./profileRoutes.js";
import { createRestaurantRouter } from "./restaurantRoutes.js";
import { createDishRouter } from "./dishRoutes.js";
import { createCartRouter } from "./cartRoutes.js";
import { createOrderRouter } from "./orderRoutes.js";
import { createGenieRouter } from "./genieRoutes.js";
import { getCatalog } from "../controllers/restaurantController.js";

export function createApiRouter() {
  const router = Router();
  router.use("/health", createHealthRouter());
  router.use("/auth", createAuthRouter());
  router.use("/profile", createProfileRouter());
  router.use("/restaurants", createRestaurantRouter());
  router.use("/dishes", createDishRouter());
  router.use("/cart", createCartRouter());
  router.use("/orders", createOrderRouter());
  router.use("/genie", createGenieRouter());
  // Extra read-only catalogue snapshot used by the marketing home page.
  router.get("/catalog", getCatalog);
  return router;
}
