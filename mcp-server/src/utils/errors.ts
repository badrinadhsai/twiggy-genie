/** Error types shared by the Commerce API client and MCP tool error mapping. */

/** An error returned by (or while calling) the Twiggy Genie Commerce API. */
export class CommerceApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "CommerceApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** The caller cancelled its MCP request while a backend call was in flight. */
export class RequestCancelledError extends Error {
  constructor() {
    super("The request was cancelled.");
    this.name = "RequestCancelledError";
  }
}

export const BACKEND_UNAVAILABLE_MESSAGE =
  "The commerce backend is currently unavailable. Please try again shortly.";

export const BACKEND_UNAVAILABLE_CODE = "BACKEND_UNAVAILABLE";
