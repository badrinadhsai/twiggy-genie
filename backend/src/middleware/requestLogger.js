/** Lightweight request logger: method, path, status and duration. */
export function requestLogger(req, res, next) {
  const config = req.app.locals.config;
  if (!config?.logRequests) return next();
  const start = process.hrtime.bigint();
  res.on("finish", () => {
    if (config.nodeEnv === "test") return;
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    const stamp = new Date().toISOString();
    // Do not log request bodies, auth headers or tokens.
    console.log(`[${stamp}] ${req.method} ${req.originalUrl} ${res.statusCode} ${ms.toFixed(1)}ms`);
  });
  next();
}
