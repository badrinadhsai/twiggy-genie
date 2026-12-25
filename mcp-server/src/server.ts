/**
 * MCP server initialization (protocol layer only, transport-agnostic).
 * Creates an McpServer with the eight mandatory tools registered.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CommerceApi } from "./services/commerceClient.js";
import { registerTools } from "./tools/index.js";

export const SERVER_NAME = "twiggy-genie-mcp-server";
export const SERVER_VERSION = "0.1.0";

export interface CreateMcpServerOptions {
  commerceApi: CommerceApi;
  serverInfo?: { name: string; version: string };
}

export function createMcpServer({ commerceApi, serverInfo }: CreateMcpServerOptions): McpServer {
  const server = new McpServer({
    name: serverInfo?.name ?? SERVER_NAME,
    version: serverInfo?.version ?? SERVER_VERSION,
  });
  registerTools(server, commerceApi);
  return server;
}
