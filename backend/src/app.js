/** Express application factory. No business logic lives here. */
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { loadConfig } from "./config/env.js";
import { createApiRouter } from "./routes/index.js";
import { createAgentRuntime } from "./agent/runtime.js";
import { requestLogger } from "./middleware/requestLogger.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";

export function createApp({ db, config = loadConfig(), agentRuntime } = {}) {
  if (!db) throw new Error("createApp requires a database adapter.");
  const app = express();
  app.locals.db = db;
  app.locals.config = config;
  app.locals.genieRuntime = agentRuntime ?? createAgentRuntime({ config });
  app.disable("x-powered-by");
  // Trust the first reverse proxy hop (e.g. Render) so req.ip and
  // express-rate-limit evaluate the real client address instead of the proxy.
  app.set("trust proxy", 1);

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        // Allow same-origin/server-to-server requests with no Origin header.
        if (!origin) return callback(null, true);
        if (config.corsOrigins.includes("*") || config.corsOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: false,
    }),
  );
  app.use(express.json({ limit: "100kb" }));
  app.use(requestLogger);

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: config.nodeEnv === "test" ? 10000 : 100,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED", message: "Too many requests. Try again later." } },
  });

  app.use("/api/auth", authLimiter);
  app.use("/api", createApiRouter());
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
