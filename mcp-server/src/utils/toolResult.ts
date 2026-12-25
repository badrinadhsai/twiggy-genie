/**
 * Helpers that turn tool handler results and errors into MCP CallToolResult
 * objects. Errors are safe, structured and never include stack traces,
 * credentials or tokens.
 */
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  BACKEND_UNAVAILABLE_CODE,
  BACKEND_UNAVAILABLE_MESSAGE,
  CommerceApiError,
  RequestCancelledError,
} from "./errors.js";

export interface ToolErrorPayload {
  error: {
    code: string;
    message: string;
    details?: unknown;
    status?: number;
  };
}

/** Successful tool result: JSON text for every client plus structured content. */
export function toolSuccess(data: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

/** Tool execution error (isError: true) carrying a machine-readable code. */
export function toolError(
  code: string,
  message: string,
  options: { details?: unknown; status?: number } = {},
): CallToolResult {
  const error: ToolErrorPayload["error"] = { code, message };
  if (options.details !== undefined) error.details = options.details;
  if (options.status !== undefined) error.status = options.status;
  const payload: ToolErrorPayload = { error };
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
  };
}

/**
 * Maps any thrown error to a safe MCP tool error result.
 *
 * - Commerce API 4xx errors keep their backend error code, message, details
 *   and HTTP status so the caller can react (diet/allergen/confirmation etc.).
 * - 5xx responses and network failures become BACKEND_UNAVAILABLE.
 * - Anything else becomes a generic INTERNAL_ERROR with no internal detail.
 */
export function toToolError(error: unknown): CallToolResult {
  if (error instanceof RequestCancelledError) {
    return toolError("REQUEST_CANCELLED", "The request was cancelled.");
  }
  if (error instanceof CommerceApiError) {
    if (error.status >= 500 || error.status === 0) {
      return toolError(BACKEND_UNAVAILABLE_CODE, BACKEND_UNAVAILABLE_MESSAGE);
    }
    return toolError(error.code, error.message, {
      ...(error.details !== undefined ? { details: error.details } : {}),
      status: error.status,
    });
  }
  return toolError("INTERNAL_ERROR", "Something went wrong while processing the request.");
}
