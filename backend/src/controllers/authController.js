import * as authService from "../services/authService.js";
import { getBearerToken } from "../middleware/auth.js";

export async function signup(req, res) {
  const result = await authService.signup(req.app.locals.db, req.validated.body, req.app.locals.config);
  res.status(201).json(result);
}

export async function login(req, res) {
  const result = await authService.login(req.app.locals.db, req.validated.body, req.app.locals.config);
  res.json(result);
}

export async function logout(req, res) {
  const token = getBearerToken(req);
  const result = await authService.logout(req.app.locals.db, token);
  res.json(result);
}

export async function me(req, res) {
  res.json({ user: req.auth.user, profile: req.auth.profile });
}
