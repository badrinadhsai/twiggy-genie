import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { loginSchema, signupSchema } from "../validators/schemas.js";
import * as authController from "../controllers/authController.js";

export function createAuthRouter() {
  const router = Router();
  router.post("/signup", validate({ body: signupSchema }), authController.signup);
  router.post("/login", validate({ body: loginSchema }), authController.login);
  router.post("/logout", requireAuth, authController.logout);
  router.get("/me", requireAuth, authController.me);
  return router;
}
