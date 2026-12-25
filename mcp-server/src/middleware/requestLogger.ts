/**
 * Minimal request logger. Logs method, path, status, duration and (after
 * authentication) the numeric user id. It never logs headers, query strings
 * or bodies, so bearer tokens and tool payloads never reach the logs.
 */
import type { NextFunction, Request, Response } from "express";
import type { AuthenticatedRequest } from "./auth.js";

export function createRequestLogger(enabled: boolean) {
  return function requestLogger(req: Request, res: Response, next: NextFunction): void {
    if (!enabled) {
      next();
      return;
    }
    const startedAt = process.hrtime.bigint();
    res.on("finish", () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
      const userId = (req as AuthenticatedRequest).auth?.extra?.userId;
      const userPart = userId !== undefined ? ` user=${String(userId)}` : "";
      console.log(
        `[mcp] ${req.method} ${req.path} ${res.statusCode} ${durationMs.toFixed(1)}ms${userPart}`,
      );
    });
    next();
  };
}
