import * as authService from "../services/authService.js";

export async function getProfile(req, res) {
  const profile = await authService.getProfile(req.app.locals.db, req.auth.user.id);
  res.json({ profile });
}

export async function updateProfile(req, res) {
  const profile = await authService.updateProfile(
    req.app.locals.db,
    req.auth.user.id,
    req.validated.body,
  );
  res.json({ profile });
}
