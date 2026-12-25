import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { createMcpApp, type McpHttpApp } from "../../src/app.js";
import { loadMcpConfig, type McpConfig } from "../../src/config/env.js";
import type { CommerceApi } from "../../src/services/commerceClient.js";

export interface TestMcpServer {
  url: string;
  port: number;
  config: McpConfig;
  mcpApp: McpHttpApp;
  server: Server;
  close(): Promise<void>;
}

/** Starts the MCP Express app on an ephemeral localhost port with an injected CommerceApi. */
export async function startTestMcpServer(
  commerceApi: CommerceApi,
  overrides: Partial<McpConfig> = {},
): Promise<TestMcpServer> {
  const config = loadMcpConfig({
    host: "127.0.0.1",
    port: 0,
    mcpPath: "/mcp",
    logRequests: false,
    ...overrides,
  });
  const mcpApp = createMcpApp({ config, commerceApi });
  const server = await new Promise<Server>((resolve, reject) => {
    const listener = mcpApp.app.listen(0, "127.0.0.1");
    listener.once("listening", () => resolve(listener));
    listener.once("error", reject);
  });
  const address = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${address.port}${config.mcpPath}`;
  return {
    url,
    port: address.port,
    config,
    mcpApp,
    server,
    async close() {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
      await mcpApp.close();
    },
  };
}

export interface ConnectedClient {
  client: Client;
  transport: StreamableHTTPClientTransport;
}

/** Connects a genuine official MCP SDK client over Streamable HTTP. */
export async function connectMcpClient(
  url: string,
  token?: string,
  options: { sessionId?: string } = {},
): Promise<ConnectedClient> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers },
    ...(options.sessionId ? { sessionId: options.sessionId } : {}),
  });
  const client = new Client({ name: "twiggy-genie-test-client", version: "1.0.0" });
  await client.connect(transport);
  return { client, transport };
}

export function initializeRequestBody(id = 1) {
  return {
    jsonrpc: "2.0",
    id,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "raw-http-test", version: "1.0.0" },
    },
  };
}

export async function rawPost(
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

export interface ParsedToolResult<T = Record<string, any>> {
  isError: boolean;
  data: T;
  error?: { code: string; message: string; details?: unknown; status?: number };
  raw: CallToolResult;
}

/** Parses the structured JSON payload of a tool result. */
export function parseToolResult<T = Record<string, any>>(result: CallToolResult): ParsedToolResult<T> {
  const textBlock = result.content.find((item) => item.type === "text");
  const parsed = textBlock && textBlock.type === "text" ? JSON.parse(textBlock.text) : null;
  if (result.isError) {
    return { isError: true, data: parsed, error: parsed.error, raw: result };
  }
  const data = (result.structuredContent ?? parsed) as T;
  return { isError: false, data, raw: result };
}
