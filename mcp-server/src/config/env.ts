/**
 * MCP server configuration loaded from environment variables.
 * Secrets (user bearer tokens) are never part of this configuration.
 */
import "dotenv/config";

export interface McpConfig {
  nodeEnv: string;
  host: string;
  port: number;
  mcpPath: string;
  backendUrl: string;
  backendTimeoutMs: number;
  sessionIdleMs: number;
  logRequests: boolean;
  corsOrigins: string[];
}

function numberFromEnv(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function normalizeMcpPath(value: string | undefined): string {
  const raw = String(value ?? "/mcp").trim() || "/mcp";
  const withSlash = raw.startsWith("/") ? raw : `/${raw}`;
  const normalized = withSlash.length > 1 ? withSlash.replace(/\/+$/, "") : withSlash;
  if (normalized === "/" || normalized === "/health") {
    throw new Error("MCP_PATH must be a dedicated path such as /mcp.");
  }
  return normalized;
}

function normalizeBackendUrl(value: string | undefined): string {
  const raw = String(value ?? "http://127.0.0.1:4000").trim() || "http://127.0.0.1:4000";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("MCP_BACKEND_URL must be a valid absolute http(s) URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("MCP_BACKEND_URL must use http:// or https://.");
  }
  if (url.username || url.password) {
    throw new Error("MCP_BACKEND_URL must not embed credentials.");
  }
  return url.toString().replace(/\/+$/, "");
}

export function loadMcpConfig(overrides: Partial<McpConfig> = {}): McpConfig {
  const nodeEnv = process.env.NODE_ENV ?? "development";
  const config: McpConfig = {
    nodeEnv,
    host:
      process.env.MCP_HOST ??
      process.env.HOST ??
      (nodeEnv === "production" ? "0.0.0.0" : "127.0.0.1"),
    port: numberFromEnv(process.env.MCP_PORT || process.env.PORT, 5001),
    mcpPath: normalizeMcpPath(process.env.MCP_PATH),
    backendUrl: normalizeBackendUrl(process.env.MCP_BACKEND_URL),
    backendTimeoutMs: numberFromEnv(process.env.MCP_BACKEND_TIMEOUT_MS, 10_000),
    sessionIdleMs: numberFromEnv(process.env.MCP_SESSION_IDLE_MINUTES, 30) * 60 * 1000,
    logRequests: process.env.LOG_REQUESTS !== "false",
    corsOrigins: (process.env.MCP_CORS_ORIGIN ?? "*")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
    ...overrides,
  };
  return config;
}
