/**
 * Twiggy Genie API service layer.
 *
 * - Base URL comes from VITE_API_BASE_URL (default "/api", proxied by Vite to
 *   the backend on http://127.0.0.1:4000 during development).
 * - The bearer token lives in localStorage and is attached to every request;
 *   the server enforces authentication and per-user ownership.
 * - Every failure is normalised into an ApiError with status, code, message
 *   and optional details so pages can show clear states.
 */
const BASE_URL = String(import.meta.env.VITE_API_BASE_URL ?? "/api").replace(/\/+$/, "");
export const TOKEN_KEY = "twiggy-genie-auth-token-v1";

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message || "Request failed.");
    this.name = "ApiError";
    this.status = status;
    this.code = code || "API_ERROR";
    this.details = details;
  }
}

function readStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

let authToken = readStoredToken();

export function getAuthToken() {
  // localStorage is the source of truth so sessions survive reloads and are
  // cleared consistently (the in-memory value is a fallback when storage is blocked).
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return authToken;
  }
}

export function setAuthToken(token) {
  authToken = token || null;
  try {
    if (authToken) localStorage.setItem(TOKEN_KEY, authToken);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage can be unavailable in private browsing — token stays in memory */
  }
}

export function clearAuthToken() {
  setAuthToken(null);
}

function buildQuery(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "" || value === false) continue;
    search.set(key, value === true ? "true" : String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

async function request(path, { method = "GET", body, auth = true, signal } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = getAuthToken();
  if (auth && token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new ApiError(0, "NETWORK_ERROR", "Cannot reach the Twiggy Genie API. Check that the backend is running.");
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const info = payload?.error ?? {};
    throw new ApiError(
      response.status,
      info.code ?? "HTTP_ERROR",
      info.message ?? `Request failed with status ${response.status}.`,
      info.details,
    );
  }
  return payload;
}

export const api = {
  health: () => request("/health", { auth: false }),

  // ---- M1: authentication & profile ----
  signup: (body) => request("/auth/signup", { method: "POST", body, auth: false }),
  login: (body) => request("/auth/login", { method: "POST", body, auth: false }),
  logout: () => request("/auth/logout", { method: "POST", body: {} }),
  me: () => request("/auth/me"),
  getProfile: () => request("/profile"),
  updateProfile: (body) => request("/profile", { method: "PUT", body }),

  // ---- M2: restaurants, menus, dishes ----
  listRestaurants: (params = {}, options = {}) =>
    request(`/restaurants${buildQuery(params)}`, options),
  getRestaurant: (idOrSlug) => request(`/restaurants/${encodeURIComponent(idOrSlug)}`),
  getMenu: (idOrSlug, params = {}) =>
    request(`/restaurants/${encodeURIComponent(idOrSlug)}/menu${buildQuery(params)}`),
  listDishes: (params = {}) => request(`/dishes${buildQuery(params)}`),
  getDish: (id) => request(`/dishes/${encodeURIComponent(id)}`),
  getCatalog: () => request("/catalog"),

  // ---- M2: cart ----
  getCart: () => request("/cart"),
  addCartItem: (body) => request("/cart/items", { method: "POST", body }),
  updateCartItem: (itemId, quantity) =>
    request(`/cart/items/${encodeURIComponent(itemId)}`, { method: "PATCH", body: { quantity } }),
  removeCartItem: (itemId) =>
    request(`/cart/items/${encodeURIComponent(itemId)}`, { method: "DELETE" }),
  clearCart: () => request("/cart", { method: "DELETE" }),

  // ---- M2: orders ----
  previewOrder: (body = {}) => request("/orders/preview", { method: "POST", body }),
  placeOrder: (body) => request("/orders", { method: "POST", body }),
  listOrders: () => request("/orders"),
  getOrder: (id) => request(`/orders/${encodeURIComponent(id)}`),
  cancelOrder: (id) => request(`/orders/${encodeURIComponent(id)}/cancel`, { method: "POST", body: {} }),
  simulateOrder: (id) =>
    request(`/orders/${encodeURIComponent(id)}/simulate`, { method: "POST", body: {} }),

  // ---- Phase 5: Genie agent (AI + MCP behind the backend) ----
  genieStatus: () => request("/genie/status", { auth: false }),
  genieConfirm: (body) => request("/genie/confirm", { method: "POST", body }),
};

/**
 * Streams one Genie agent turn from POST /api/genie/chat.
 *
 * The backend returns the AI SDK UI message stream as Server-Sent Events.
 * Each parsed JSON event is passed to onEvent; HTTP errors (401, 400, 503 for
 * AI_NOT_CONFIGURED / MCP_UNAVAILABLE) become ApiError before streaming starts.
 * The bearer token is attached from localStorage like every other API call.
 */
export async function streamGenieChat({ conversationId, messages, signal, onEvent }) {
  const headers = { "Content-Type": "application/json", Accept: "text/event-stream" };
  const token = getAuthToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`${BASE_URL}/genie/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({ conversationId, messages }),
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new ApiError(0, "NETWORK_ERROR", "Cannot reach the Twiggy Genie API. Check that the backend is running.");
  }

  if (!response.ok) {
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    const info = payload?.error ?? {};
    throw new ApiError(
      response.status,
      info.code ?? "HTTP_ERROR",
      info.message ?? `Request failed with status ${response.status}.`,
      info.details,
    );
  }

  if (!response.body || typeof response.body.getReader !== "function") {
    // Very small responses (or test doubles) may only expose text().
    const raw = typeof response.text === "function" ? await response.text() : "";
    consumeSse(raw, onEvent, true);
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      buffer = consumeSse(buffer, onEvent, false);
    }
    buffer += decoder.decode();
    consumeSse(buffer, onEvent, true);
  } finally {
    try {
      await reader.cancel();
    } catch {
      /* the stream may already be closed */
    }
  }
}

/** Parses "data: {...}" SSE blocks; returns the incomplete trailing block. */
function consumeSse(buffer, onEvent, final) {
  const blocks = String(buffer ?? "").split(/\r?\n\r?\n/);
  const remainder = final ? "" : (blocks.pop() ?? "");
  for (const block of blocks) {
    if (!block.trim()) continue;
    const dataLines = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("data:")) dataLines.push(line.slice(5).replace(/^ /, ""));
    }
    if (dataLines.length === 0) continue;
    const payload = dataLines.join("\n").trim();
    if (!payload || payload === "[DONE]") continue;
    try {
      onEvent(JSON.parse(payload));
    } catch {
      /* ignore non-JSON keep-alives */
    }
  }
  return remainder;
}

export default api;
