/** Bearer-token authentication middleware backed by hashed sessions. */
import { getSessionUser, logout } from "../services/authService.js";
import { unauthorized } from "../utils/errors.js";

function readBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || typeof header !== "string") return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export async function requireAuth(req, res, next) {
  const token = readBearerToken(req);
  if (!token) return next(unauthorized("Authentication is required. Send Authorization: Bearer <token>."));
  const session = await getSessionUser(req.app.locals.db, token);
  if (!session) return next(unauthorized("Your session is invalid or has expired. Please sign in again."));
  req.auth = { token, sessionId: session.sessionId, user: session.user, profile: session.profile };
  next();
}

export function getBearerToken(req) {
  return readBearerToken(req);
}

export async function revokeCurrentSession(req) {
  if (req.auth?.token) {
    await logout(req.app.locals.db, req.auth.token);
  }
}
