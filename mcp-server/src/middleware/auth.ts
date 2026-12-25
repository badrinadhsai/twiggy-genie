/**
 * Per-user bearer authentication middleware.
 *
 * Tokens are validated by the existing backend authentication service via
 * `GET /api/auth/me`, which hashes the presented token with SHA-256 and checks
 * the `sessions` row for revocation and expiry. The MCP server never verifies
 * passwords or token hashes itself and never logs the token.
 *
 * On success `req.auth` is populated in the shape expected by the MCP SDK
 * Streamable HTTP transport so tool handlers receive it as `extra.authInfo`.
 */
import type { NextFunction, Request, Response } from "express";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import type { CommerceApi } from "../services/commerceClient.js";
import { CommerceApiError } from "../utils/errors.js";

export interface AuthenticatedRequest extends Request {
  auth?: AuthInfo;
}

function escapeHeaderValue(value: string): string {
  return value.replace(/["\\\r\n]/g, "'");
}

function sendUnauthorized(res: Response, description: string): void {
  res.set(
    "WWW-Authenticate",
    `Bearer error="invalid_token", error_description="${escapeHeaderValue(description)}"`,
  );
  res.status(401).json({ error: "invalid_token", error_description: description });
}

function readBearerToken(header: string | undefined): string | null {
  if (!header || typeof header !== "string") return null;
  const match = header.match(/^Bearer\s+(\S+)$/i);
  if (!match) return null;
  const token = match[1];
  if (token.length < 16 || token.length > 512) return null;
  return token;
}

export function createBearerAuth(commerceApi: CommerceApi) {
  return async function requireBearerAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
    const token = readBearerToken(req.headers.authorization);
    if (!token) {
      sendUnauthorized(
        res,
        "Missing or malformed Authorization header. Send Authorization: Bearer <token>.",
      );
      return;
    }

    try {
      const session = await commerceApi.getMe(token);
      const userId = session?.user?.id;
      if (!Number.isInteger(userId) || userId <= 0) {
        sendUnauthorized(res, "The session is invalid, expired or revoked. Please sign in again.");
        return;
      }
      const authInfo: AuthInfo = {
        token,
        clientId: String(userId),
        scopes: [],
        extra: {
          userId,
          email: session.user.email,
        },
      };
      (req as AuthenticatedRequest).auth = authInfo;
      next();
    } catch (error) {
      if (error instanceof CommerceApiError && error.status === 401) {
        sendUnauthorized(res, "The session is invalid, expired or revoked. Please sign in again.");
        return;
      }
      // Backend down/timeout/misconfigured: fail closed, do not accept the request.
      res.set("Retry-After", "5");
      res.status(503).json({
        error: "temporarily_unavailable",
        error_description: "The authentication service is temporarily unavailable. Try again shortly.",
      });
    }
  };
}
