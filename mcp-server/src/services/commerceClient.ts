/**
 * Reusable client for the existing Phase 3 Commerce API.
 *
 * The MCP server never talks to PostgreSQL and never re-implements business
 * rules: every call goes through the authenticated Commerce REST API with the
 * validated caller's bearer token. Tokens are only sent in the Authorization
 * header and are never logged.
 */
import {
  BACKEND_UNAVAILABLE_CODE,
  BACKEND_UNAVAILABLE_MESSAGE,
  CommerceApiError,
  RequestCancelledError,
} from "../utils/errors.js";

export interface CommerceLocation {
  lat: number;
  lng: number;
}

export interface AuthUser {
  id: number;
  email: string;
  createdAt?: string;
}

export interface AuthProfile {
  userId: number;
  name: string;
  email: string;
  city: string;
  address: string;
  diet: string;
  allergens: string[];
  budget: number;
  updatedAt?: string;
}

export interface AuthSession {
  user: AuthUser;
  profile: AuthProfile;
}

export interface SearchRestaurantsQuery {
  q?: string;
  city?: string;
  cuisine?: string;
  vegFriendly?: boolean;
  priceBand?: number;
  minRating?: number;
  status?: "open" | "closed" | "all";
  sort?: "recommended" | "rating" | "price-low" | "price-high" | "name";
  page?: number;
  limit?: number;
}

export interface MenuQuery {
  vegType?: "veg" | "nonveg" | "egg";
  jainFriendly?: boolean;
  minPrice?: number;
  maxPrice?: number;
}

export interface RestaurantListResponse {
  data: Array<Record<string, unknown>>;
  pagination: { page: number; limit: number; total: number; totalPages: number };
  facets: { cities: string[]; cuisines: string[] };
}

export interface MenuResponse {
  restaurant: Record<string, unknown>;
  dishes: Array<Record<string, unknown>>;
  categories: unknown[];
}

export interface CartItem {
  itemId: number;
  dishId: string;
  qty: number;
  quantity: number;
  dish: Record<string, unknown>;
  lineTotal: number;
}

export interface CartTotals {
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
  itemCount: number;
  approvalRequired: boolean;
  approvalThreshold: number;
  [key: string]: unknown;
}

export interface Cart {
  id: number;
  restaurantId: string | null;
  restaurant: Record<string, unknown> | null;
  items: CartItem[];
  totals: CartTotals;
  cartSignature: string;
  [key: string]: unknown;
}

export interface CartResponse {
  cart: Cart;
}

export interface PreviewItem {
  dishId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  vegType: string;
  jainFriendly: boolean;
  allergens: string[];
}

export interface OrderPreview {
  confirmationId: string;
  expiresAt: string;
  restaurant: Record<string, unknown>;
  items: PreviewItem[];
  totals: CartTotals;
  approvalRequired: boolean;
  approvalThreshold: number;
  eta: Record<string, unknown>;
  cartSignature: string;
  simulated: boolean;
  note: string;
  [key: string]: unknown;
}

export interface PreviewResponse {
  preview: OrderPreview;
}

export interface OrderStatusEntry {
  status: string;
  note: string;
  actor: string;
  at: string;
}

export interface Order {
  id: string;
  status: string;
  restaurant: Record<string, unknown> | null;
  items: Array<Record<string, unknown>>;
  statusHistory: OrderStatusEntry[];
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
  simulated: boolean;
  placedAt: string;
  deliveredAt: string | null;
  cancelledAt: string | null;
  [key: string]: unknown;
}

export interface OrderResponse {
  order: Order;
}

export interface AddToCartInput {
  dishId: string;
  quantity: number;
  replaceCart: boolean;
}

export interface PreviewOrderInput {
  location?: CommerceLocation;
}

export interface PlaceOrderInput {
  confirmationId: string;
  approvedOverLimit?: boolean;
  location?: CommerceLocation;
}

export interface RequestOptions {
  signal?: AbortSignal;
}

export interface CommerceApi {
  getMe(token: string, options?: RequestOptions): Promise<AuthSession>;
  searchRestaurants(
    token: string,
    query: SearchRestaurantsQuery,
    options?: RequestOptions,
  ): Promise<RestaurantListResponse>;
  getMenu(
    token: string,
    restaurantId: string,
    query: MenuQuery,
    options?: RequestOptions,
  ): Promise<MenuResponse>;
  getCart(token: string, options?: RequestOptions): Promise<CartResponse>;
  addToCart(token: string, input: AddToCartInput, options?: RequestOptions): Promise<CartResponse>;
  previewOrder(token: string, input: PreviewOrderInput, options?: RequestOptions): Promise<PreviewResponse>;
  placeOrder(token: string, input: PlaceOrderInput, options?: RequestOptions): Promise<OrderResponse>;
  getOrder(token: string, orderId: string, options?: RequestOptions): Promise<OrderResponse>;
  cancelOrder(token: string, orderId: string, options?: RequestOptions): Promise<OrderResponse>;
}

type QueryValue = string | number | boolean | undefined;

/** HTTP implementation backed by the existing Express Commerce API. */
export class HttpCommerceApi implements CommerceApi {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(baseUrl: string, timeoutMs = 10_000) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.timeoutMs = timeoutMs;
  }

  getMe(token: string, options: RequestOptions = {}): Promise<AuthSession> {
    return this.request<AuthSession>("GET", "/api/auth/me", { token, ...options });
  }

  searchRestaurants(
    token: string,
    query: SearchRestaurantsQuery,
    options: RequestOptions = {},
  ): Promise<RestaurantListResponse> {
    return this.request<RestaurantListResponse>("GET", "/api/restaurants", {
      token,
      query: query as Record<string, QueryValue>,
      ...options,
    });
  }

  getMenu(
    token: string,
    restaurantId: string,
    query: MenuQuery,
    options: RequestOptions = {},
  ): Promise<MenuResponse> {
    return this.request<MenuResponse>(
      "GET",
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu`,
      { token, query: query as Record<string, QueryValue>, ...options },
    );
  }

  getCart(token: string, options: RequestOptions = {}): Promise<CartResponse> {
    return this.request<CartResponse>("GET", "/api/cart", { token, ...options });
  }

  addToCart(token: string, input: AddToCartInput, options: RequestOptions = {}): Promise<CartResponse> {
    return this.request<CartResponse>("POST", "/api/cart/items", {
      token,
      body: input,
      ...options,
    });
  }

  previewOrder(
    token: string,
    input: PreviewOrderInput,
    options: RequestOptions = {},
  ): Promise<PreviewResponse> {
    return this.request<PreviewResponse>("POST", "/api/orders/preview", {
      token,
      body: input,
      ...options,
    });
  }

  placeOrder(token: string, input: PlaceOrderInput, options: RequestOptions = {}): Promise<OrderResponse> {
    return this.request<OrderResponse>("POST", "/api/orders", {
      token,
      body: input,
      ...options,
    });
  }

  getOrder(token: string, orderId: string, options: RequestOptions = {}): Promise<OrderResponse> {
    return this.request<OrderResponse>("GET", `/api/orders/${encodeURIComponent(orderId)}`, {
      token,
      ...options,
    });
  }

  cancelOrder(token: string, orderId: string, options: RequestOptions = {}): Promise<OrderResponse> {
    return this.request<OrderResponse>(
      "POST",
      `/api/orders/${encodeURIComponent(orderId)}/cancel`,
      { token, body: {}, ...options },
    );
  }

  private buildSignal(signal?: AbortSignal): AbortSignal {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    return signal ? AbortSignal.any([signal, timeout]) : timeout;
  }

  private async request<T>(
    method: "GET" | "POST",
    path: string,
    options: { token: string; query?: Record<string, QueryValue>; body?: unknown; signal?: AbortSignal },
  ): Promise<T> {
    const url = new URL(`${this.baseUrl}${path}`);
    if (options.query) {
      for (const [key, value] of Object.entries(options.query)) {
        if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
      }
    }

    const headers: Record<string, string> = {
      Accept: "application/json",
      Authorization: `Bearer ${options.token}`,
    };
    const init: RequestInit = {
      method,
      headers,
      signal: this.buildSignal(options.signal),
    };
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }

    let response: Response;
    try {
      response = await fetch(url, init);
    } catch {
      if (options.signal?.aborted) throw new RequestCancelledError();
      throw new CommerceApiError(0, BACKEND_UNAVAILABLE_CODE, BACKEND_UNAVAILABLE_MESSAGE);
    }

    let text = "";
    try {
      text = await response.text();
    } catch {
      if (options.signal?.aborted) throw new RequestCancelledError();
      throw new CommerceApiError(0, BACKEND_UNAVAILABLE_CODE, BACKEND_UNAVAILABLE_MESSAGE);
    }

    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      if (response.status >= 500) {
        throw new CommerceApiError(response.status, BACKEND_UNAVAILABLE_CODE, BACKEND_UNAVAILABLE_MESSAGE);
      }
      const body = parsed as { error?: { code?: unknown; message?: unknown; details?: unknown } } | null;
      const code = typeof body?.error?.code === "string" ? body.error.code : "BACKEND_REQUEST_REJECTED";
      const message =
        typeof body?.error?.message === "string"
          ? body.error.message
          : "The commerce backend rejected the request.";
      throw new CommerceApiError(response.status, code, message, body?.error?.details);
    }

    if (parsed === null || typeof parsed !== "object") {
      throw new CommerceApiError(502, BACKEND_UNAVAILABLE_CODE, BACKEND_UNAVAILABLE_MESSAGE);
    }
    return parsed as T;
  }
}
