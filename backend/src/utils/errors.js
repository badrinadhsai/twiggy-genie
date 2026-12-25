/** Application error with an HTTP status and stable machine-readable code. */
export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (code, message, details) => new AppError(400, code, message, details);
export const unauthorized = (message = "Authentication is required.") =>
  new AppError(401, "UNAUTHORIZED", message);
export const forbidden = (code = "FORBIDDEN", message = "You do not have access to this resource.") =>
  new AppError(403, code, message);
export const notFound = (code = "NOT_FOUND", message = "Resource not found.") =>
  new AppError(404, code, message);
export const conflict = (code, message, details) => new AppError(409, code, message, details);
export const unprocessable = (code, message, details) => new AppError(422, code, message, details);
