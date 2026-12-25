/** Central error handling: JSON error body, safe messages, no secret leakage. */
import { AppError } from "../utils/errors.js";

export function notFoundHandler(req, res) {
  res.status(404).json({
    error: { code: "ROUTE_NOT_FOUND", message: `No route matches ${req.method} ${req.path}.` },
  });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  if (error instanceof AppError) {
    return res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
        ...(error.details !== undefined ? { details: error.details } : {}),
      },
    });
  }

  // PostgreSQL constraint/invalid-input errors that were not handled earlier.
  if (error?.code === "23505") {
    return res.status(409).json({
      error: { code: "CONFLICT", message: "The request conflicts with an existing record." },
    });
  }
  if (error?.code === "23503" || error?.code === "23514" || error?.code === "22P02") {
    return res.status(400).json({
      error: { code: "INVALID_INPUT", message: "The request contains invalid data." },
    });
  }
  if (error?.type === "entity.parse.failed") {
    return res.status(400).json({
      error: { code: "INVALID_JSON", message: "Request body is not valid JSON." },
    });
  }

  const status = Number.isInteger(error?.status) && error.status >= 400 && error.status < 500
    ? error.status
    : 500;
  if (status >= 500 && req.app?.locals?.config?.nodeEnv !== "test") {
    console.error("[error]", req.method, req.originalUrl, error?.message ?? error);
  }
  return res.status(status).json({
    error: {
      code: status >= 500 ? "INTERNAL_ERROR" : "REQUEST_ERROR",
      message: status >= 500 ? "Something went wrong on the server." : "The request could not be completed.",
    },
  });
}
