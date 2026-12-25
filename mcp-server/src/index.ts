/**
 * MCP server entry point: loads config, wires the Commerce API client and
 * starts the Streamable HTTP endpoint (default http://127.0.0.1:5001/mcp).
 */
import type { Server } from "node:http";
import { pathToFileURL } from "node:url";
import { createMcpApp } from "./app.js";
import { loadMcpConfig, type McpConfig } from "./config/env.js";
import { HttpCommerceApi } from "./services/commerceClient.js";

export interface StartedMcpServer {
  server: Server;
  config: McpConfig;
  close(): Promise<void>;
}

/** Starts the HTTP server on an already-created Express app. Used by index.ts and tests. */
export async function startMcpServer(overrides: Partial<McpConfig> = {}): Promise<StartedMcpServer> {
  const config = loadMcpConfig(overrides);
  const commerceApi = new HttpCommerceApi(config.backendUrl, config.backendTimeoutMs);
  const mcpApp = createMcpApp({ config, commerceApi });

  const server = await new Promise<Server>((resolve, reject) => {
    const httpServer = mcpApp.app.listen(config.port, config.host);
    httpServer.once("listening", () => resolve(httpServer));
    httpServer.once("error", reject);
  });

  return {
    server,
    config,
    async close() {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        // Close idle keep-alive sockets so shutdown does not hang.
        server.closeIdleConnections?.();
      });
      await mcpApp.close();
    },
  };
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(entry).href;
  } catch {
    return false;
  }
}

if (isMainModule()) {
  const started = await startMcpServer().catch((error: unknown) => {
    console.error(`Failed to start Twiggy Genie MCP server: ${(error as Error)?.message ?? error}`);
    process.exit(1);
  });

  const address = started.server.address();
  const host = typeof address === "object" && address ? address.address : started.config.host;
  const port = typeof address === "object" && address ? address.port : started.config.port;
  console.log(`Twiggy Genie MCP server listening on http://${host}:${port}${started.config.mcpPath}`);
  console.log(`Commerce API backend: ${started.config.backendUrl}`);
  console.log("Streamable HTTP transport; every /mcp request requires Authorization: Bearer <token>.");

  let shuttingDown = false;
  async function shutdown(signal: string): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received, shutting down MCP server...`);
    try {
      await started.close();
      process.exit(0);
    } catch {
      process.exit(1);
    }
  }
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}
