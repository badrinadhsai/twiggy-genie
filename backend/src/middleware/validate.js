/** Converts Zod validation failures into a clean 400 error response. */
import { AppError } from "../utils/errors.js";

/**
 * Usage: router.post("/", validate({ body: schema, query: schema }), handler)
 * Parsed values are available on req.validated.{body,query,params}.
 */
export function validate(schemas = {}) {
  return (req, res, next) => {
    try {
      const validated = {
        body: req.body ?? {},
        query: req.query ?? {},
        params: req.params ?? {},
      };
      for (const key of ["body", "query", "params"]) {
        if (!schemas[key]) continue;
        const result = schemas[key].safeParse(validated[key]);
        if (!result.success) {
          const details = result.error.issues.map((issue) => ({
            path: issue.path.join(".") || key,
            message: issue.message,
          }));
          throw new AppError(400, "VALIDATION_ERROR", "Request validation failed.", details);
        }
        validated[key] = result.data;
      }
      req.validated = validated;
      next();
    } catch (error) {
      next(error);
    }
  };
}
