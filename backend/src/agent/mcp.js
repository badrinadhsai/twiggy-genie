/**
 * Live MCP client wrapper used by the Genie agent.
 *
 * - Opens one authenticated Streamable HTTP session per chat request /
 *   confirmation request, forwarding the user's backend-issued bearer token.
 * - Discovers the tool list at connection time and verifies the eight
 *   mandatory Twiggy Genie tools exist before the model can call anything.
 * - Only allowlisted tools can be invoked; every call is bounded by a timeout
 *   and linked to the request abort signal.
 * - Never logs tokens, headers or raw upstream error bodies.
 */
import { createMCPClient } from "@ai-sdk/mcp";
import { AppError } from "../utils/errors.js";

export const MCP_TOOL_NAMES = Object.freeze([
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
]);

/**
 * Tools exposed to the language model. place_order is deliberately withheld:
 * only the user-triggered confirm route may invoke it with the server-held
 * confirmationId.
 */
export const AGENT_TOOL_NAMES = Object.freeze(
  MCP_TOOL_NAMES.filter((name) => name !== "place_order"),
);

export class McpToolError extends Error {
  constructor(code, message, details, status) {
    super(message || "The commerce tool could not complete the request.");
    this.name = "McpToolError";
    this.code = code || "TOOL_ERROR";
    this.details = details;
    this.toolStatus = status;
  }
}

export function parseToolPayload(raw) {
  if (!raw || typeof raw !== "object") {
    throw new McpToolError("MCP_INVALID_RESPONSE", "The commerce tool returned an unexpected response.");
  }

  const textPart = Array.isArray(raw.content)
    ? raw.content.find((part) => part?.type === "text" && typeof part.text === "string")
    : null;
  let parsedText = null;
  if (textPart) {
    try {
      parsedText = JSON.parse(textPart.text);
    } catch {
      parsedText = null;
    }
  }

  if (raw.isError) {
    const payload =
      parsedText && typeof parsedText === "object"
        ? parsedText
        : raw.structuredContent && typeof raw.structuredContent === "object"
          ? raw.structuredContent
          : {};
    const error = payload.error && typeof payload.error === "object" ? payload.error : {};
    throw new McpToolError(
      typeof error.code === "string" ? error.code : "TOOL_ERROR",
      typeof error.message === "string"
        ? error.message
        : "The commerce tool could not complete the request.",
      error.details,
      Number.isInteger(error.status) ? error.status : undefined,
    );
  }

  if (raw.structuredContent && typeof raw.structuredContent === "object") {
    return raw.structuredContent;
  }
  if (parsedText && typeof parsedText === "object") return parsedText;
  throw new McpToolError("MCP_INVALID_RESPONSE", "The commerce tool returned an unexpected response.");
}

export async function defaultCreateMcpClient({ url, token, timeoutMs }) {
  return createMCPClient({
    transport: {
      type: "http",
      url,
      headers: { Authorization: `Bearer ${token}` },
    },
    protocolVersionDiscovery: false,
    maxRetries: 0,
    initializationOptions: { timeout: timeoutMs, maxTotalTimeout: timeoutMs },
    clientName: "twiggy-genie-agent",
  });
}

function unavailable(message) {
  return new AppError(503, "MCP_UNAVAILABLE", message);
}

function raceTimeout(promise, ms, onLate) {
  let timer;
  let timedOut = false;
  if (typeof onLate === "function") {
    Promise.resolve(promise).then(
      (value) => {
        if (timedOut) {
          try {
            onLate(value);
          } catch {
            /* best effort cleanup for a late connection */
          }
        }
      },
      () => {},
    );
  }
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      reject(new Error("MCP_TIMEOUT"));
    }, ms);
    timer.unref?.();
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Connects to MCP, lists tools, verifies all eight mandatory tools and returns
 * a small session facade with timeout-bounded callTool/close helpers.
 */
export async function openMcpSession({
  url,
  token,
  timeoutMs = 8000,
  createMcpClient = defaultCreateMcpClient,
}) {
  if (!token || typeof token !== "string") {
    throw new AppError(401, "UNAUTHORIZED", "Authentication is required.");
  }

  let client;
  try {
    client = await raceTimeout(createMcpClient({ url, token, timeoutMs }), timeoutMs, (late) =>
      late?.close?.(),
    );
  } catch {
    throw unavailable(
      "Genie's MCP tools are unavailable right now. Check that the MCP server is running and try again.",
    );
  }

  async function closeClient() {
    try {
      await client?.close?.();
    } catch {
      /* closing a broken session is best-effort */
    }
  }

  let listed;
  try {
    listed = await raceTimeout(
      client.listTools({ options: { timeout: timeoutMs } }),
      timeoutMs,
      () => closeClient(),
    );
  } catch {
    await closeClient();
    throw unavailable("Genie could not discover MCP tools. Please try again in a moment.");
  }

  const toolsArray = Array.isArray(listed?.tools) ? listed.tools : [];
  const tools = new Map();
  for (const tool of toolsArray) {
    if (tool && typeof tool.name === "string") tools.set(tool.name, tool);
  }
  const missing = MCP_TOOL_NAMES.filter((name) => !tools.has(name));
  if (missing.length > 0) {
    await closeClient();
    throw new AppError(
      503,
      "MCP_TOOLS_MISMATCH",
      "Genie's MCP server did not expose all required commerce tools.",
      { missing },
    );
  }

  async function callTool({ name, input, signal, timeoutMs: callTimeoutMs = timeoutMs }) {
    if (!MCP_TOOL_NAMES.includes(name)) {
      throw new McpToolError("TOOL_NOT_ALLOWED", "That tool is not available to Genie.");
    }
    if (!tools.has(name)) {
      throw new McpToolError("TOOL_NOT_FOUND", "That MCP tool is not registered.");
    }

    const controller = new AbortController();
    let timedOut = false;
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener("abort", onAbort, { once: true });
    }
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, callTimeoutMs);
    timer.unref?.();

    try {
      const raw = await client.callTool({
        name,
        arguments: input && typeof input === "object" ? input : {},
        options: { signal: controller.signal, timeout: callTimeoutMs, maxTotalTimeout: callTimeoutMs },
      });
      return parseToolPayload(raw);
    } catch (error) {
      if (error instanceof McpToolError) throw error;
      if (timedOut) {
        throw new McpToolError("MCP_TIMEOUT", "The commerce tool timed out. Please try again.");
      }
      if (signal?.aborted) {
        throw new McpToolError("REQUEST_CANCELLED", "The request was cancelled.");
      }
      throw new McpToolError(
        "MCP_UNAVAILABLE",
        "The commerce tool server could not complete the request. Please try again.",
      );
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  return {
    tools,
    hasTool: (name) => tools.has(name),
    getDefinition: (name) => tools.get(name) ?? null,
    callTool,
    close: closeClient,
  };
}
