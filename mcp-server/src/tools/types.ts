import type { CommerceApi } from "../services/commerceClient.js";

/** Per-request context for tool handlers. Identity comes only from the bearer token. */
export interface ToolContext {
  /** Validated bearer token of the authenticated caller; forwarded to the Commerce API. */
  token: string;
  /** Authenticated user id resolved from the token by the backend. */
  userId: number;
  api: CommerceApi;
  signal?: AbortSignal;
}
