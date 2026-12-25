import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { HttpCommerceApi } from "../../src/services/commerceClient.js";
import {
  BACKEND_UNAVAILABLE_CODE,
  BACKEND_UNAVAILABLE_MESSAGE,
  CommerceApiError,
  RequestCancelledError,
} from "../../src/utils/errors.js";

interface StubRequest {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
  body: string;
}

type StubHandler = (req: StubRequest, res: ServerResponse) => void | Promise<void>;

const closers: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (closers.length > 0) await closers.pop()!().catch(() => {});
});

async function startStub(handler: StubHandler): Promise<{ url: string; port: number; requests: StubRequest[] }> {
  const requests: StubRequest[] = [];
  const server: Server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk.toString("utf8");
    const record: StubRequest = {
      method: req.method ?? "",
      url: req.url ?? "",
      headers: req.headers,
      body,
    };
    requests.push(record);
    try {
      await handler(record, res);
    } catch {
      if (!res.headersSent) res.statusCode = 500;
      if (!res.writableEnded) res.end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as AddressInfo).port;
  closers.push(
    () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      }),
  );
  return { url: `http://127.0.0.1:${port}`, port, requests };
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const text = JSON.stringify(payload);
  res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(text) });
  res.end(text);
}

const TOKEN = "t".repeat(64);

describe("HttpCommerceApi request mapping", () => {
  it("calls every Commerce API endpoint with the bearer token, query string and JSON body", async () => {
    const { url, requests } = await startStub((req, res) => {
      if (req.method === "GET" && req.url === "/api/auth/me") {
        return sendJson(res, 200, {
          user: { id: 7, email: "u@example.com" },
          profile: { userId: 7, email: "u@example.com", diet: "veg", allergens: [] },
        });
      }
      if (req.method === "GET" && req.url.startsWith("/api/restaurants?")) {
        return sendJson(res, 200, { data: [{ id: "R059" }], pagination: { page: 1, limit: 2, total: 1, totalPages: 1 }, facets: { cities: [], cuisines: [] } });
      }
      if (req.method === "GET" && req.url.startsWith("/api/restaurants/")) {
        return sendJson(res, 200, { restaurant: { id: "R 059" }, dishes: [], categories: [] });
      }
      if (req.method === "GET" && req.url === "/api/cart") {
        return sendJson(res, 200, { cart: { id: 1, items: [], restaurantId: null, restaurant: null, totals: {}, cartSignature: "" } });
      }
      if (req.method === "POST" && req.url === "/api/cart/items") {
        return sendJson(res, 201, { cart: { id: 1, items: [{ dishId: "D1472", qty: 2 }], restaurantId: "R059", restaurant: {}, totals: {}, cartSignature: "D1472:2" } });
      }
      if (req.method === "POST" && req.url === "/api/orders/preview") {
        return sendJson(res, 200, { preview: { confirmationId: "conf_x", items: [], totals: {}, approvalRequired: false } });
      }
      if (req.method === "POST" && req.url === "/api/orders") {
        return sendJson(res, 201, { order: { id: "TG-1", status: "PLACED", items: [], statusHistory: [] } });
      }
      if (req.method === "GET" && req.url === "/api/orders/TG-1") {
        return sendJson(res, 200, { order: { id: "TG-1", status: "PLACED", items: [], statusHistory: [] } });
      }
      if (req.method === "POST" && req.url === "/api/orders/TG-1/cancel") {
        return sendJson(res, 200, { order: { id: "TG-1", status: "CANCELLED", items: [], statusHistory: [] } });
      }
      return sendJson(res, 404, { error: { code: "NOT_FOUND", message: "stub: no route" } });
    });

    const api = new HttpCommerceApi(url, 5_000);

    const me = await api.getMe(TOKEN);
    expect(me.user).toMatchObject({ id: 7, email: "u@example.com" });

    const list = await api.searchRestaurants(TOKEN, {
      q: "dosa",
      city: "Pune",
      cuisine: "South Indian",
      vegFriendly: true,
      priceBand: 2,
      minRating: 4.2,
      status: "open",
      sort: "rating",
      page: 2,
      limit: 3,
    });
    expect(list.data).toEqual([{ id: "R059" }]);

    await api.getMenu(TOKEN, "R 059", { vegType: "veg", jainFriendly: false, minPrice: 100, maxPrice: 300 });
    await api.getCart(TOKEN);
    const added = await api.addToCart(TOKEN, { dishId: "D1472", quantity: 2, replaceCart: false });
    expect(added.cart.cartSignature).toBe("D1472:2");
    await api.previewOrder(TOKEN, { location: { lat: 18.5, lng: 73.8 } });
    await api.placeOrder(TOKEN, {
      confirmationId: "conf_12345678",
      approvedOverLimit: true,
      location: { lat: 18.5, lng: 73.8 },
    });
    await api.getOrder(TOKEN, "TG-1");
    await api.cancelOrder(TOKEN, "TG-1");

    // Every request used the fixed base URL, a bearer token header and JSON accept.
    expect(requests).toHaveLength(9);
    for (const request of requests) {
      expect(request.headers.authorization).toBe(`Bearer ${TOKEN}`);
      expect(request.headers.accept).toBe("application/json");
    }

    const restaurantSearch = requests.find((r) => r.url.startsWith("/api/restaurants?"))!;
    const searchParams = new URL(restaurantSearch.url, "http://stub").searchParams;
    expect(Object.fromEntries(searchParams.entries())).toEqual({
      q: "dosa",
      city: "Pune",
      cuisine: "South Indian",
      vegFriendly: "true",
      priceBand: "2",
      minRating: "4.2",
      status: "open",
      sort: "rating",
      page: "2",
      limit: "3",
    });
    // Undefined filters must be omitted, not serialized as "undefined".
    const menuRequest = requests.find((r) => r.url.startsWith("/api/restaurants/R%20059/menu"))!;
    expect(menuRequest.url).toBe("/api/restaurants/R%20059/menu?vegType=veg&jainFriendly=false&minPrice=100&maxPrice=300");

    const addRequest = requests.find((r) => r.url === "/api/cart/items")!;
    expect(addRequest.headers["content-type"]).toBe("application/json");
    expect(JSON.parse(addRequest.body)).toEqual({ dishId: "D1472", quantity: 2, replaceCart: false });

    const previewRequest = requests.find((r) => r.url === "/api/orders/preview")!;
    expect(JSON.parse(previewRequest.body)).toEqual({ location: { lat: 18.5, lng: 73.8 } });

    const placeRequest = requests.find((r) => r.url === "/api/orders" && r.method === "POST")!;
    expect(JSON.parse(placeRequest.body)).toEqual({
      confirmationId: "conf_12345678",
      approvedOverLimit: true,
      location: { lat: 18.5, lng: 73.8 },
    });

    const cancelRequest = requests.find((r) => r.url === "/api/orders/TG-1/cancel")!;
    expect(cancelRequest.method).toBe("POST");
    expect(JSON.parse(cancelRequest.body)).toEqual({});
  });
});

describe("HttpCommerceApi error mapping", () => {
  it("preserves backend 4xx error code, message, details and status", async () => {
    const responses: Record<string, { status: number; body: unknown }> = {
      "/api/restaurants": { status: 400, body: { error: { code: "VALIDATION_ERROR", message: "Invalid query.", details: { field: "limit" } } } },
      "/api/restaurants/R404/menu": { status: 404, body: { error: { code: "RESTAURANT_NOT_FOUND", message: "Restaurant not found." } } },
      "/api/cart/items": { status: 422, body: { error: { code: "DIET_RESTRICTION", message: "Not allowed.", details: { dishId: "D1" } } } },
      "/api/orders": { status: 422, body: { error: { code: "APPROVAL_REQUIRED", message: "Approve first.", details: { total: 2183, approvalThreshold: 2000 } } } },
      "/api/orders/TG-404": { status: 404, body: { error: { code: "ORDER_NOT_FOUND", message: "Order not found." } } },
      "/api/auth/me": { status: 401, body: { error: { code: "UNAUTHORIZED", message: "Your session is invalid or has expired." } } },
    };
    const { url } = await startStub((req, res) => {
      const pathOnly = new URL(req.url, "http://stub").pathname;
      const match = responses[pathOnly];
      if (match) return sendJson(res, match.status, match.body);
      return sendJson(res, 200, { cart: { items: [] } });
    });
    const api = new HttpCommerceApi(url, 5_000);

    const attempts: Array<() => Promise<unknown>> = [
      () => api.searchRestaurants(TOKEN, { limit: 101 }),
      () => api.getMenu(TOKEN, "R404", {}),
      () => api.addToCart(TOKEN, { dishId: "D1", quantity: 1, replaceCart: false }),
      () => api.placeOrder(TOKEN, { confirmationId: "conf_12345678" }),
      () => api.getOrder(TOKEN, "TG-404"),
      () => api.getMe(TOKEN),
    ];
    const expected = [
      { status: 400, code: "VALIDATION_ERROR", message: "Invalid query.", details: { field: "limit" } },
      { status: 404, code: "RESTAURANT_NOT_FOUND", message: "Restaurant not found." },
      { status: 422, code: "DIET_RESTRICTION", message: "Not allowed.", details: { dishId: "D1" } },
      { status: 422, code: "APPROVAL_REQUIRED", message: "Approve first.", details: { total: 2183, approvalThreshold: 2000 } },
      { status: 404, code: "ORDER_NOT_FOUND", message: "Order not found." },
      { status: 401, code: "UNAUTHORIZED", message: "Your session is invalid or has expired." },
    ];

    for (let index = 0; index < attempts.length; index++) {
      const error = await attempts[index]!().then(
        () => null,
        (caught: unknown) => caught,
      );
      expect(error, expected[index]!.code).toBeInstanceOf(CommerceApiError);
      const typed = error as CommerceApiError;
      expect(typed).toMatchObject(expected[index]!);
      if (expected[index]!.details === undefined) expect(typed.details).toBeUndefined();
    }
  });

  it("turns 5xx, malformed success bodies and unknown error shapes into safe errors without leaking backend text", async () => {
    const { url } = await startStub((req, res) => {
      if (req.url === "/api/cart") {
        const text = JSON.stringify({
          error: { code: "INTERNAL_ERROR", message: "password=supersecret postgres://admin:pw@db crashed" },
        });
        res.writeHead(500, { "content-type": "application/json" });
        return res.end(text);
      }
      if (req.url === "/api/restaurants") {
        res.writeHead(503, { "content-type": "text/html" });
        return res.end("<html>gateway secret token</html>");
      }
      if (req.url === "/api/auth/me") {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end("this is not json");
      }
      if (req.url === "/api/orders/TG-1") {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify("just a string"));
      }
      if (req.url === "/api/orders") {
        res.writeHead(409, { "content-type": "text/plain" });
        return res.end("plain text conflict");
      }
      if (req.url === "/api/orders/TG-1/cancel") {
        res.writeHead(409, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: { code: 123, message: null } }));
      }
      return sendJson(res, 500, {});
    });
    const api = new HttpCommerceApi(url, 5_000);

    const serverErrors: Array<() => Promise<unknown>> = [
      () => api.getCart(TOKEN),
      () => api.searchRestaurants(TOKEN, {}),
      () => api.getMe(TOKEN),
      () => api.getOrder(TOKEN, "TG-1"),
    ];
    for (const attempt of serverErrors) {
      const error = (await attempt().then(
        () => null,
        (caught: unknown) => caught,
      )) as CommerceApiError;
      expect(error).toBeInstanceOf(CommerceApiError);
      expect(error.status).toBeGreaterThanOrEqual(500);
      expect(error.code).toBe(BACKEND_UNAVAILABLE_CODE);
      expect(error.message).toBe(BACKEND_UNAVAILABLE_MESSAGE);
      expect(error.message).not.toMatch(/supersecret|password|postgres|gateway|json/i);
    }

    const plainConflict = (await api.placeOrder(TOKEN, { confirmationId: "conf_12345678" }).then(
      () => null,
      (caught: unknown) => caught,
    )) as CommerceApiError;
    expect(plainConflict).toBeInstanceOf(CommerceApiError);
    expect(plainConflict).toMatchObject({
      status: 409,
      code: "BACKEND_REQUEST_REJECTED",
      message: "The commerce backend rejected the request.",
    });

    const malformedError = (await api.cancelOrder(TOKEN, "TG-1").then(
      () => null,
      (caught: unknown) => caught,
    )) as CommerceApiError;
    expect(malformedError).toMatchObject({
      status: 409,
      code: "BACKEND_REQUEST_REJECTED",
      message: "The commerce backend rejected the request.",
    });
  });

  it("maps connection failures, timeouts and caller cancellation distinctly", async () => {
    // Connection refused: port 9 (discard) has no listener on localhost.
    const deadApi = new HttpCommerceApi("http://127.0.0.1:9", 1_000);
    const refused = (await deadApi.getCart(TOKEN).then(
      () => null,
      (caught: unknown) => caught,
    )) as CommerceApiError;
    expect(refused).toBeInstanceOf(CommerceApiError);
    expect(refused).toMatchObject({
      status: 0,
      code: BACKEND_UNAVAILABLE_CODE,
      message: BACKEND_UNAVAILABLE_MESSAGE,
    });

    const { url } = await startStub(async (_req, res) => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      if (!res.writableEnded && !res.destroyed) sendJson(res, 200, { cart: { items: [] } });
    });

    // Timeout shorter than the stub's delay.
    const timingOutApi = new HttpCommerceApi(url, 80);
    const timedOut = (await timingOutApi.getCart(TOKEN).then(
      () => null,
      (caught: unknown) => caught,
    )) as CommerceApiError;
    expect(timedOut).toBeInstanceOf(CommerceApiError);
    expect(timedOut).toMatchObject({
      status: 0,
      code: BACKEND_UNAVAILABLE_CODE,
      message: BACKEND_UNAVAILABLE_MESSAGE,
    });

    // Caller abort while the request is in flight.
    const slowApi = new HttpCommerceApi(url, 5_000);
    const controller = new AbortController();
    const pending = slowApi.getCart(TOKEN, { signal: controller.signal });
    setTimeout(() => controller.abort(), 40);
    const cancelled = await pending.then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(cancelled).toBeInstanceOf(RequestCancelledError);
  });
});
