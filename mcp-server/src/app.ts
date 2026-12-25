/**
 * HTTP layer for the remote MCP server: Express 5 + the official MCP SDK
 * Streamable HTTP transport (stateful sessions) at MCP_PATH (default /mcp).
 *
 * - Every MCP request (POST initialize, POST messages, GET SSE, DELETE) must
 *   carry a bearer token validated by the backend authentication service.
 * - Sessions are created by the SDK transport on initialize, are bound to the
 *   authenticated user who created them, and are rejected for other users.
 * - Each request's tool calls use the token validated on that request via
 *   `req.auth` -> `extra.authInfo`; no token is ever stored on the session.
 */
import { randomUUID } from "node:crypto";
import cors, { type CorsOptions } from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpConfig } from "./config/env.js";
import { createBearerAuth, type AuthenticatedRequest } from "./middleware/auth.js";
import { createRequestLogger } from "./middleware/requestLogger.js";
import { createMcpServer, SERVER_NAME, SERVER_VERSION } from "./server.js";
import type { CommerceApi } from "./services/commerceClient.js";

interface McpSession {
  sessionId: string;
  userId: number;
  transport: StreamableHTTPServerTransport;
  server: McpServer;
  createdAt: number;
  lastSeenAt: number;
}

export interface CreateMcpAppOptions {
  config: McpConfig;
  commerceApi: CommerceApi;
}

export interface McpHttpApp {
  app: express.Express;
  /** Number of live MCP sessions (for tests and graceful shutdown). */
  sessionCount(): number;
  /** Closes all MCP transports/servers and stops background timers. */
  close(): Promise<void>;
}

type AsyncRoute = (req: Request, res: Response) => Promise<void>;

function asyncRoute(handler: AsyncRoute) {
  return (req: Request, res: Response, next: NextFunction): void => {
    handler(req, res).catch(next);
  };
}

function sendJsonRpcError(
  res: Response,
  status: number,
  code: number,
  message: string,
  headers: Record<string, string> = {},
): void {
  if (res.headersSent) return;
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  res.status(status).json({ jsonrpc: "2.0", error: { code, message }, id: null });
}

export function createMcpApp({ config, commerceApi }: CreateMcpAppOptions): McpHttpApp {
  const app = express();
  app.disable("x-powered-by");

  const sessions = new Map<string, McpSession>();
  const requireBearerAuth = createBearerAuth(commerceApi);
  const jsonBody = express.json({ limit: "256kb" });

  const corsOptions: CorsOptions = {
    origin: config.corsOrigins.includes("*") ? "*" : config.corsOrigins,
    methods: ["GET", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Authorization",
      "Content-Type",
      "Accept",
      "Mcp-Session-Id",
      "Mcp-Protocol-Version",
      "Last-Event-ID",
    ],
    exposedHeaders: ["Mcp-Session-Id", "WWW-Authenticate"],
    maxAge: 600,
  };
  app.use(cors(corsOptions));
  app.use(createRequestLogger(config.logRequests));

  async function createSession(userId: number): Promise<McpSession> {
    let session!: McpSession;
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (sessionId: string) => {
        session.sessionId = sessionId;
        sessions.set(sessionId, session);
      },
      onsessionclosed: (sessionId: string) => {
        sessions.delete(sessionId);
      },
    });
    const server = createMcpServer({ commerceApi });
    session = {
      sessionId: "",
      userId,
      transport,
      server,
      createdAt: Date.now(),
      lastSeenAt: Date.now(),
    };
    await server.connect(transport);
    return session;
  }

  const handleMcp = async (req: Request, res: Response): Promise<void> => {
    const auth = (req as AuthenticatedRequest).auth;
    const userId = Number(auth?.extra?.userId);
    if (!auth || !Number.isInteger(userId) || userId <= 0) {
      sendJsonRpcError(res, 401, -32001, "Unauthorized", {
        "WWW-Authenticate": 'Bearer error="invalid_token"',
      });
      return;
    }

    const headerValue = req.headers["mcp-session-id"];
    const sessionId = Array.isArray(headerValue) ? headerValue[0] : headerValue;
    const method = req.method.toUpperCase();

    if (method === "POST") {
      if (!req.is("application/json")) {
        sendJsonRpcError(res, 415, -32000, "Unsupported Media Type: Content-Type must be application/json");
        return;
      }

      if (sessionId) {
        const session = sessions.get(sessionId);
        if (!session) {
          sendJsonRpcError(res, 404, -32001, "Session not found");
          return;
        }
        if (session.userId !== userId) {
          sendJsonRpcError(res, 403, -32003, "Forbidden: this session belongs to another user");
          return;
        }
        session.lastSeenAt = Date.now();
        await session.transport.handleRequest(req, res, req.body);
        return;
      }

      if (isInitializeRequest(req.body)) {
        let session: McpSession | undefined;
        try {
          session = await createSession(userId);
          await session.transport.handleRequest(req, res, req.body);
        } catch (error) {
          if (session?.sessionId) sessions.delete(session.sessionId);
          throw error;
        }
        return;
      }

      sendJsonRpcError(
        res,
        400,
        -32000,
        "Bad Request: No valid session ID provided. Send an initialize request first.",
      );
      return;
    }

    if (method === "GET" || method === "DELETE") {
      if (!sessionId) {
        sendJsonRpcError(res, 400, -32000, "Bad Request: Mcp-Session-Id header is required");
        return;
      }
      const session = sessions.get(sessionId);
      if (!session) {
        sendJsonRpcError(res, 404, -32001, "Session not found");
        return;
      }
      if (session.userId !== userId) {
        sendJsonRpcError(res, 403, -32003, "Forbidden: this session belongs to another user");
        return;
      }
      session.lastSeenAt = Date.now();
      // GET opens the standalone SSE stream; DELETE closes the session.
      await session.transport.handleRequest(req, res);
      return;
    }

    sendJsonRpcError(res, 405, -32000, "Method not allowed", { Allow: "GET, POST, DELETE" });
  };

  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      service: SERVER_NAME,
      version: SERVER_VERSION,
      transport: "streamable-http",
      endpoint: config.mcpPath,
      simulatedCommerce: true,
    });
  });

  app.post(config.mcpPath, requireBearerAuth, jsonBody, asyncRoute(handleMcp));
  app.get(config.mcpPath, requireBearerAuth, asyncRoute(handleMcp));
  app.delete(config.mcpPath, requireBearerAuth, asyncRoute(handleMcp));
  app.all(config.mcpPath, (req, res) => {
    res.setHeader("Allow", "GET, POST, DELETE");
    sendJsonRpcError(res, 405, -32000, "Method not allowed");
  });

  app.use((req, res) => {
    sendJsonRpcError(res, 404, -32000, `No route matches ${req.method} ${req.path}`);
  });

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) {
      res.end();
      return;
    }
    const typed = error as { type?: string; status?: number; message?: string };
    if (typed?.type === "entity.parse.failed") {
      sendJsonRpcError(res, 400, -32700, "Parse error: Invalid JSON");
      return;
    }
    if (typed?.type === "entity.too.large") {
      sendJsonRpcError(res, 413, -32000, "Request body too large");
      return;
    }
    if (config.logRequests) {
      console.error(`[mcp] unhandled error on ${req.method} ${req.path}: ${typed?.message ?? "unknown error"}`);
    }
    sendJsonRpcError(res, 500, -32603, "Internal server error");
  });

  // Expire idle sessions (transport-level cleanup only; no tokens are stored).
  const sweepIntervalMs = Math.max(50, Math.min(config.sessionIdleMs, 60_000));
  const sweepTimer = setInterval(() => {
    const now = Date.now();
    for (const [sessionId, session] of sessions) {
      if (now - session.lastSeenAt > config.sessionIdleMs) {
        sessions.delete(sessionId);
        void session.server.close().catch(() => {});
      }
    }
  }, sweepIntervalMs);
  sweepTimer.unref?.();

  async function close(): Promise<void> {
    clearInterval(sweepTimer);
    const live = [...sessions.values()];
    sessions.clear();
    await Promise.allSettled(live.map((session) => session.server.close()));
  }

  return {
    app,
    sessionCount: () => sessions.size,
    close,
  };
}
