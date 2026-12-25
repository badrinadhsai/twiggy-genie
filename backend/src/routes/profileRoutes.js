import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { profileUpdateSchema } from "../validators/schemas.js";
import * as profileController from "../controllers/profileController.js";

export function createProfileRouter() {
  const router = Router();
  router.use(requireAuth);
  router.get("/", profileController.getProfile);
  router.put("/", validate({ body: profileUpdateSchema }), profileController.updateProfile);
  return router;
}
