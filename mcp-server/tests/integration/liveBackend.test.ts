/**
 * Live integration tests: real MCP Streamable HTTP server + real official MCP
 * SDK client + real existing backend processes (`backend/src/server.js`) +
 * real PostgreSQL (configured in backend/.env). Every backend instance is a
 * temporary process on an ephemeral localhost port; primary instances use the
 * default TTLs and two extra instances use short TTLs to test genuine
 * confirmation and session expiry without touching the database.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { TOOL_NAMES } from "../../src/tools/index.js";
import {
  backendJson,
  logout,
  signup,
  startBackend,
  startLiveMcp,
  uniqueEmail,
  type RunningBackend,
} from "../helpers/liveBackend.js";
import {
  connectMcpClient,
  initializeRequestBody,
  parseToolResult,
  rawPost,
  type TestMcpServer,
} from "../helpers/mcpTestApp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

const PUNE_LOCATION = { lat: 18.5204, lng: 73.8567 };

let backend: RunningBackend;
let mcp: TestMcpServer;
let expiryBackend: RunningBackend;
let expiryMcp: TestMcpServer;
let sessionExpiryBackend: RunningBackend;
let sessionExpiryMcp: TestMcpServer;
let unreachableMcp: TestMcpServer;

const clients: Array<{ client: Client; transport: StreamableHTTPClientTransport }> = [];

async function openClient(server: TestMcpServer, token: string) {
  const connected = await connectMcpClient(server.url, token);
  clients.push(connected);
  return connected;
}

async function callTool(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  return parseToolResult(result as CallToolResult);
}

function rawText(result: CallToolResult): string {
  return result.content
    .map((item) => (item.type === "text" ? item.text : ""))
    .join("\n");
}

beforeAll(async () => {
  [backend, expiryBackend, sessionExpiryBackend] = await Promise.all([
    startBackend(),
    startBackend({ CONFIRMATION_TTL_SECONDS: "1" }),
    startBackend({ SESSION_TTL_HOURS: "0.001" }), // 3.6 seconds
  ]);
  [mcp, expiryMcp, sessionExpiryMcp] = await Promise.all([
    startLiveMcp(backend.url),
    startLiveMcp(expiryBackend.url),
    startLiveMcp(sessionExpiryBackend.url),
  ]);
  // This app points at a port where nothing is listening (connection refused).
  unreachableMcp = await startLiveMcp("http://127.0.0.1:9", { backendTimeoutMs: 1_000 });
});

afterEach(async () => {
  while (clients.length > 0) {
    const { client } = clients.pop()!;
    await client.close().catch(() => {});
  }
});

afterAll(async () => {
  await Promise.allSettled([
    mcp?.close(),
    expiryMcp?.close(),
    sessionExpiryMcp?.close(),
    unreachableMcp?.close(),
  ]);
  await Promise.allSettled([backend?.stop(), expiryBackend?.stop(), sessionExpiryBackend?.stop()]);
});

describe("live authentication and session security", () => {
  it("serves /health and rejects missing, malformed, invalid and revoked bearer tokens on every /mcp method", async () => {
    const health = await fetch(new URL("/health", mcp.url));
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({
      status: "ok",
      service: "twiggy-genie-mcp-server",
      transport: "streamable-http",
      endpoint: "/mcp",
      simulatedCommerce: true,
    });

    // Missing / malformed headers on POST, GET and DELETE.
    for (const [method, init] of [
      ["POST", { body: JSON.stringify(initializeRequestBody()), headers: { "content-type": "application/json", accept: "application/json, text/event-stream" } }],
      ["GET", { headers: { accept: "text/event-stream" } }],
      ["DELETE", {}],
    ] as const) {
      const response = await fetch(mcp.url, { method, ...(init as RequestInit) });
      expect(response.status, `${method} without token`).toBe(401);
      expect(response.headers.get("www-authenticate")).toContain('Bearer error="invalid_token"');
      const body = await response.json();
      expect(body.error).toBe("invalid_token");
      expect(JSON.stringify(body)).not.toMatch(/stack|password/i);
    }

    for (const authorization of [
      "Basic dXNlcjpwYXNz",
      "Bearer",
      "Bearer not-a-real-token-value-000000",
      `Bearer ${"0".repeat(64)}`,
    ]) {
      const response = await rawPost(mcp.url, initializeRequestBody(), { Authorization: authorization });
      expect(response.status, authorization).toBe(401);
      expect(response.headers.get("www-authenticate")).toContain('Bearer error="invalid_token"');
      await response.body?.cancel();
    }

    // Official SDK client cannot connect without or with an invalid token.
    await expect(connectMcpClient(mcp.url)).rejects.toThrow();
    await expect(connectMcpClient(mcp.url, "0".repeat(64))).rejects.toThrow();

    // A real signed-up token works, and stops working after logout (revoked).
    const user = await signup(backend.url);
    const connected = await openClient(mcp, user.token);
    const listed = await connected.client.listTools();
    expect(listed.tools).toHaveLength(8);

    await logout(backend.url, user.token);
    const afterLogout = await rawPost(mcp.url, initializeRequestBody(), {
      Authorization: `Bearer ${user.token}`,
    });
    expect(afterLogout.status).toBe(401);
    const body = await afterLogout.json();
    expect(body.error).toBe("invalid_token");
    expect(body.error_description).toMatch(/invalid, expired or revoked/i);
  });

  it("re-validates the token on every request: revoking mid-session rejects further MCP calls", async () => {
    const user = await signup(backend.url);
    const { client, transport } = await openClient(mcp, user.token);
    expect((await client.listTools()).tools).toHaveLength(8);
    const sessionId = transport.sessionId!;

    await logout(backend.url, user.token);

    const response = await rawPost(
      mcp.url,
      { jsonrpc: "2.0", id: 99, method: "tools/list" },
      { Authorization: `Bearer ${user.token}`, "mcp-session-id": sessionId },
    );
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body.error).toBe("invalid_token");
  });

  it("rejects an expired session token (real backend session TTL)", async () => {
    const user = await signup(sessionExpiryBackend.url);
    const expiresAt = Date.parse(user.expiresAt);
    expect(Number.isFinite(expiresAt)).toBe(true);
    expect(expiresAt).toBeGreaterThan(Date.now());

    const init = await rawPost(sessionExpiryMcp.url, initializeRequestBody(1), {
      Authorization: `Bearer ${user.token}`,
    });
    expect(init.status).toBe(200);
    const sessionId = init.headers.get("mcp-session-id");
    expect(sessionId).toBeTruthy();
    await init.text();

    const waitMs = Math.max(500, expiresAt - Date.now() + 400);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    expect(Date.parse(user.expiresAt)).toBeLessThanOrEqual(Date.now());

    const afterExpiry = await rawPost(
      sessionExpiryMcp.url,
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      { Authorization: `Bearer ${user.token}`, "mcp-session-id": sessionId! },
    );
    expect(afterExpiry.status).toBe(401);
    const body = await afterExpiry.json();
    expect(body.error).toBe("invalid_token");
    expect(body.error_description).toMatch(/invalid, expired or revoked/i);
  });

  it("fails closed when the authentication backend is unreachable", async () => {
    const response = await rawPost(unreachableMcp.url, initializeRequestBody(), {
      Authorization: `Bearer ${"a".repeat(64)}`,
    });
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("5");
    const body = await response.json();
    expect(body.error).toBe("temporarily_unavailable");
    expect(JSON.stringify(body)).not.toMatch(/ECONNREFUSED|127\.0\.0\.1|stack/i);
  });
});

describe("live end-to-end commerce flow", () => {
  it("search → menu → add → view → preview → explicit place → track → cancel against real PostgreSQL", async () => {
    const user = await signup(backend.url, { diet: "nonveg", allergens: [] });
    const { client, transport } = await openClient(mcp, user.token);
    expect(transport.sessionId).toMatch(/^[0-9a-f-]{36}$/);

    // tools/list exposes exactly the eight mandatory tools.
    const listed = await client.listTools();
    expect(listed.tools.map((tool) => tool.name).sort()).toEqual([...TOOL_NAMES].sort());
    expect(listed.tools).toHaveLength(8);

    // search_restaurants
    const search = await callTool(client, "search_restaurants", { q: "dosa", limit: 5 });
    expect(search.isError).toBe(false);
    expect(search.data.restaurants.length).toBe(5);
    expect(search.data.pagination).toMatchObject({ page: 1, limit: 5 });
    expect(search.data.pagination.total).toBeGreaterThanOrEqual(5);
    expect(search.data.facets.cities.length).toBeGreaterThan(0);
    expect(search.data.facets.cuisines.length).toBeGreaterThan(0);
    expect(search.data.contentNotice).toMatch(/untrusted/i);
    for (const restaurant of search.data.restaurants) {
      expect(typeof restaurant.id).toBe("string");
      expect(typeof restaurant.name).toBe("string");
      expect(typeof restaurant.description).toBe("string");
    }

    const exact = await callTool(client, "search_restaurants", {
      q: "Grill Cafe 59",
      city: "Pune",
      status: "open",
      limit: 10,
    });
    expect(exact.isError).toBe(false);
    expect(exact.data.restaurants.map((r: any) => r.id)).toContain("R059");
    const r059Summary = exact.data.restaurants.find((r: any) => r.id === "R059");
    expect(r059Summary).toMatchObject({ name: "Grill Cafe 59", city: "Pune", is_open: true });

    // get_menu by ID and by slug.
    const menu = await callTool(client, "get_menu", { restaurantId: "R059", vegType: "veg" });
    expect(menu.isError).toBe(false);
    expect(menu.data.restaurant).toMatchObject({ id: "R059", name: "Grill Cafe 59", is_open: true });
    expect(menu.data.dishes.length).toBeGreaterThan(0);
    for (const dish of menu.data.dishes) expect(dish.veg_type).toBe("veg");
    const dish = menu.data.dishes.find((d: any) => d.id === "D1472");
    expect(dish).toMatchObject({
      id: "D1472",
      name: "Schezwan Fried Rice (Combo)",
      price: 231,
      veg_type: "veg",
      jain_friendly: false,
      allergens: ["soy"],
      prep_minutes: 30,
      restaurant_id: "R059",
    });
    expect(menu.data.contentNotice).toMatch(/untrusted/i);

    const bySlug = await callTool(client, "get_menu", { restaurantId: r059Summary.slug });
    expect(bySlug.isError).toBe(false);
    expect(bySlug.data.restaurant.id).toBe("R059");

    // The menu is read-only: cart is still empty and no order exists.
    const emptyCart = await callTool(client, "view_cart");
    expect(emptyCart.isError).toBe(false);
    expect(emptyCart.data.cart).toMatchObject({ restaurantId: null, restaurant: null, items: [] });
    expect(emptyCart.data.cart.totals.total).toBe(0);

    const emptyPreview = await callTool(client, "preview_order");
    expect(emptyPreview.isError).toBe(true);
    expect(emptyPreview.error).toMatchObject({ code: "CART_EMPTY", status: 422 });

    // add_to_cart
    const added = await callTool(client, "add_to_cart", { dishId: "D1472", quantity: 2 });
    expect(added.isError).toBe(false);
    expect(added.data.cart).toMatchObject({
      restaurantId: "R059",
      restaurant: { id: "R059", name: "Grill Cafe 59", city: "Pune" },
      cartSignature: "D1472:2",
    });
    const cartItem = added.data.cart.items[0];
    expect(cartItem).toMatchObject({
      dishId: "D1472",
      qty: 2,
      quantity: 2,
      lineTotal: 462,
      dish: { id: "D1472", name: "Schezwan Fried Rice (Combo)", price: 231, allergens: ["soy"] },
    });
    expect(added.data.cart.totals).toMatchObject({
      subtotal: 462,
      deliveryFee: 39,
      taxes: 23,
      total: 524,
      itemCount: 2,
      approvalThreshold: 2000,
      approvalRequired: false,
    });

    // view_cart returns the same server-authoritative cart.
    const viewed = await callTool(client, "view_cart");
    expect(viewed.isError).toBe(false);
    expect(viewed.data.cart).toEqual(added.data.cart);

    // preview_order
    const previewResult = await callTool(client, "preview_order", { location: PUNE_LOCATION });
    expect(previewResult.isError).toBe(false);
    const preview = previewResult.data.preview;
    expect(preview.confirmationId).toMatch(/^conf_[0-9a-f]{48}$/);
    expect(Date.parse(preview.expiresAt)).toBeGreaterThan(Date.now());
    expect(preview.restaurant).toMatchObject({ id: "R059", name: "Grill Cafe 59", city: "Pune" });
    expect(preview.items).toEqual([
      {
        dishId: "D1472",
        name: "Schezwan Fried Rice (Combo)",
        unitPrice: 231,
        quantity: 2,
        lineTotal: 462,
        vegType: "veg",
        jainFriendly: false,
        allergens: ["soy"],
      },
    ]);
    expect(preview.totals).toMatchObject({
      subtotal: 462,
      deliveryFee: 39,
      taxes: 23,
      total: 524,
      approvalRequired: false,
    });
    expect(preview.approvalRequired).toBe(false);
    expect(preview.approvalThreshold).toBe(2000);
    expect(preview.eta).toMatchObject({ prepMinutes: 30, needsAddress: false });
    expect(preview.eta.travelMinutes).toBeGreaterThan(0);
    expect(preview.eta.totalMinutes).toBeGreaterThanOrEqual(30);
    expect(preview.simulated).toBe(true);
    expect(preview.note).toMatch(/simulated/i);
    expect(previewResult.data.nextStep).toContain(preview.confirmationId);
    expect(previewResult.data.nextStep).toMatch(/explicitly confirms/i);

    // A preview must not place an order or alter the cart.
    const ordersBefore = await backendJson<{ data: unknown[] }>(backend.url, "GET", "/api/orders", user.token);
    expect(ordersBefore.status).toBe(200);
    expect(ordersBefore.body.data).toHaveLength(0);
    const stillThere = await callTool(client, "view_cart");
    expect(stillThere.data.cart.cartSignature).toBe(added.data.cart.cartSignature);

    // place_order with the confirmation from the preview.
    const placed = await callTool(client, "place_order", {
      confirmationId: preview.confirmationId,
      location: PUNE_LOCATION,
    });
    expect(placed.isError).toBe(false);
    const order = placed.data.order;
    expect(order).toMatchObject({
      userId: user.user.id,
      restaurantId: "R059",
      restaurant: { id: "R059", name: "Grill Cafe 59", city: "Pune", cuisine: "Chinese" },
      status: "PLACED",
      subtotal: 462,
      deliveryFee: 39,
      taxes: 23,
      total: 524,
      simulated: true,
      deliveredAt: null,
      cancelledAt: null,
    });
    expect(order.id).toMatch(/^TG-/);
    expect(order.etaMinutes).toBeGreaterThanOrEqual(30);
    expect(order.items).toHaveLength(1);
    expect(order.items[0]).toMatchObject({
      dishId: "D1472",
      name: "Schezwan Fried Rice (Combo)",
      unitPrice: 231,
      quantity: 2,
      lineTotal: 462,
      vegType: "veg",
      allergens: ["soy"],
    });
    expect(order.statusHistory).toHaveLength(1);
    expect(order.statusHistory[0]).toMatchObject({ status: "PLACED", actor: "system" });
    expect(order.statusHistory[0].note).toMatch(/simulated/i);
    expect(placed.data.notice).toMatch(/simulated/i);

    // The cart is cleared after placement.
    const cleared = await callTool(client, "view_cart");
    expect(cleared.data.cart).toMatchObject({ restaurantId: null, restaurant: null, items: [] });
    const ordersAfter = await backendJson<{ data: Array<{ id: string }> }>(backend.url, "GET", "/api/orders", user.token);
    expect(ordersAfter.body.data.map((o) => o.id)).toEqual([order.id]);

    // Confirmation is single-use.
    const reused = await callTool(client, "place_order", { confirmationId: preview.confirmationId });
    expect(reused.isError).toBe(true);
    expect(reused.error).toMatchObject({ code: "CONFIRMATION_USED", status: 409 });

    // track_order
    const tracked = await callTool(client, "track_order", { orderId: order.id });
    expect(tracked.isError).toBe(false);
    expect(tracked.data.order).toMatchObject({
      id: order.id,
      status: "PLACED",
      simulated: true,
      total: 524,
      restaurant: { id: "R059", name: "Grill Cafe 59" },
    });
    expect(tracked.data.order.statusHistory).toHaveLength(1);
    expect(tracked.data.tracking).toMatchObject({ simulated: true, simulatorGenerated: true });
    expect(tracked.data.tracking.notice).toMatch(/simulator/i);

    // cancel_order while PLACED
    const cancelled = await callTool(client, "cancel_order", { orderId: order.id });
    expect(cancelled.isError).toBe(false);
    expect(cancelled.data.order).toMatchObject({ id: order.id, status: "CANCELLED" });
    expect(cancelled.data.order.cancelledAt).toEqual(expect.any(String));
    const history = cancelled.data.order.statusHistory;
    expect(history).toHaveLength(2);
    expect(history[1]).toMatchObject({ status: "CANCELLED", actor: "customer" });
    expect(cancelled.data.notice).toMatch(/simulated/i);

    const trackedAfterCancel = await callTool(client, "track_order", { orderId: order.id });
    expect(trackedAfterCancel.data.order.status).toBe("CANCELLED");

    const cancelAgain = await callTool(client, "cancel_order", { orderId: order.id });
    expect(cancelAgain.isError).toBe(true);
    expect(cancelAgain.error).toMatchObject({
      code: "INVALID_STATE",
      status: 409,
      details: { status: "CANCELLED" },
    });
  });

  it("keeps carts, confirmations, orders and MCP sessions strictly per user", async () => {
    const userA = await signup(backend.url);
    const userB = await signup(backend.url);
    const a = await openClient(mcp, userA.token);
    const b = await openClient(mcp, userB.token);
    const sessionA = a.transport.sessionId!;

    // Carts are isolated.
    await callTool(a.client, "add_to_cart", { dishId: "D1472", quantity: 2 });
    const cartBBefore = await callTool(b.client, "view_cart");
    expect(cartBBefore.data.cart.items).toEqual([]);
    expect(cartBBefore.data.cart.restaurantId).toBeNull();

    // B cannot forge A's identity through tool arguments.
    const forged = (await b.client.callTool({
      name: "add_to_cart",
      arguments: { dishId: "D1472", userId: userA.user.id },
    })) as CallToolResult;
    expect(forged.isError).toBe(true);
    expect(rawText(forged)).toMatch(/Input validation error/i);
    expect(rawText(forged)).toMatch(/userId|Unrecognized key/i);
    const cartBAfterForge = await callTool(b.client, "view_cart");
    expect(cartBAfterForge.data.cart.items).toEqual([]);

    await callTool(b.client, "add_to_cart", { dishId: "D0001", quantity: 1 });
    const cartA = await callTool(a.client, "view_cart");
    expect(cartA.data.cart.items.map((item: any) => item.dishId)).toEqual(["D1472"]);
    const cartB = await callTool(b.client, "view_cart");
    expect(cartB.data.cart.items.map((item: any) => item.dishId)).toEqual(["D0001"]);
    expect(cartB.data.cart.restaurantId).toBe("R001");

    // A's confirmation cannot be used by B, and does not leak A's cart.
    const previewA = await callTool(a.client, "preview_order");
    const confirmationId = previewA.data.preview.confirmationId;
    const stolen = await callTool(b.client, "place_order", { confirmationId });
    expect(stolen.isError).toBe(true);
    expect(stolen.error).toMatchObject({ code: "INVALID_CONFIRMATION", status: 409 });
    expect(rawText(stolen.raw)).not.toContain("R059");

    // A places the order; B cannot see or cancel it.
    const placedA = await callTool(a.client, "place_order", { confirmationId });
    expect(placedA.isError).toBe(false);
    const orderId = placedA.data.order.id;

    for (const name of ["track_order", "cancel_order"] as const) {
      const attempt = await callTool(b.client, name, { orderId });
      expect(attempt.isError, name).toBe(true);
      expect(attempt.error, name).toEqual({ code: "ORDER_NOT_FOUND", message: "Order not found.", status: 404 });
      expect(rawText(attempt.raw)).not.toContain("Grill Cafe 59");
    }
    const trackA = await callTool(a.client, "track_order", { orderId });
    expect(trackA.data.order.status).toBe("PLACED");
    const cancelB = await callTool(b.client, "cancel_order", { orderId });
    expect(cancelB.isError).toBe(true);

    // B cannot use A's MCP session id for POST, GET or DELETE.
    const forgedPost = await rawPost(
      mcp.url,
      { jsonrpc: "2.0", id: 41, method: "tools/list" },
      { Authorization: `Bearer ${userB.token}`, "mcp-session-id": sessionA },
    );
    expect(forgedPost.status).toBe(403);
    expect((await forgedPost.json()).error.code).toBe(-32003);

    const forgedGet = await fetch(mcp.url, {
      method: "GET",
      headers: { Authorization: `Bearer ${userB.token}`, "mcp-session-id": sessionA, Accept: "text/event-stream" },
    });
    expect(forgedGet.status).toBe(403);
    await forgedGet.body?.cancel();

    const forgedDelete = await fetch(mcp.url, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${userB.token}`, "mcp-session-id": sessionA },
    });
    expect(forgedDelete.status).toBe(403);
    await forgedDelete.body?.cancel();

    // A's session still works, and A can still cancel its own order.
    expect((await a.client.listTools()).tools).toHaveLength(8);
    const ownCancel = await callTool(a.client, "cancel_order", { orderId });
    expect(ownCancel.isError).toBe(false);
    expect(ownCancel.data.order.status).toBe("CANCELLED");
  });

  it("enforces backend guardrails: closed kitchen, cart conflict, quantity limit, not-found and invalid confirmation", async () => {
    const user = await signup(backend.url);
    const { client } = await openClient(mcp, user.token);

    // Existing closed restaurant in the dataset (R013, is_open = false).
    const closed = await callTool(client, "add_to_cart", { dishId: "D0301" });
    expect(closed.isError).toBe(true);
    expect(closed.error).toMatchObject({
      code: "RESTAURANT_CLOSED",
      status: 409,
      details: { restaurantId: "R013" },
    });
    expect(closed.error.message).toMatch(/closed/i);

    // Unknown restaurant and dish.
    const missingRestaurant = await callTool(client, "get_menu", { restaurantId: "R999" });
    expect(missingRestaurant.error).toMatchObject({ code: "RESTAURANT_NOT_FOUND", status: 404 });
    const missingDish = await callTool(client, "add_to_cart", { dishId: "D99999" });
    expect(missingDish.error).toMatchObject({ code: "DISH_NOT_FOUND", status: 404 });

    // One-kitchen cart rule: D1472 is R059, D0001 is R001.
    const first = await callTool(client, "add_to_cart", { dishId: "D1472", quantity: 1 });
    expect(first.isError).toBe(false);
    expect(first.data.cart.restaurantId).toBe("R059");

    const conflict = await callTool(client, "add_to_cart", { dishId: "D0001", quantity: 1 });
    expect(conflict.isError).toBe(true);
    expect(conflict.error).toMatchObject({
      code: "CART_RESTAURANT_CONFLICT",
      status: 409,
      details: { currentRestaurantId: "R059", requestedRestaurantId: "R001" },
    });
    const afterConflict = await callTool(client, "view_cart");
    expect(afterConflict.data.cart.items.map((i: any) => i.dishId)).toEqual(["D1472"]);

    // replaceCart: true explicitly replaces the cart.
    const replaced = await callTool(client, "add_to_cart", { dishId: "D0001", quantity: 1, replaceCart: true });
    expect(replaced.isError).toBe(false);
    expect(replaced.data.cart.restaurantId).toBe("R001");
    expect(replaced.data.cart.items.map((i: any) => [i.dishId, i.qty])).toEqual([["D0001", 1]]);

    // Invalid confirmation ID for a non-empty cart.
    const invalidConfirmation = await callTool(client, "place_order", {
      confirmationId: "conf_doesnotexist0000000000000000000000000000000000",
    });
    expect(invalidConfirmation.isError).toBe(true);
    expect(invalidConfirmation.error).toMatchObject({ code: "INVALID_CONFIRMATION", status: 409 });

    // Quantity limit: 20 is allowed in total, adding more is rejected.
    const limitUser = await signup(backend.url);
    const limitClient = await openClient(mcp, limitUser.token);
    const twenty = await callTool(limitClient.client, "add_to_cart", { dishId: "D1472", quantity: 20 });
    expect(twenty.isError).toBe(false);
    expect(twenty.data.cart.items[0].qty).toBe(20);
    const overLimit = await callTool(limitClient.client, "add_to_cart", { dishId: "D1472", quantity: 1 });
    expect(overLimit.isError).toBe(true);
    expect(overLimit.error).toMatchObject({ code: "QUANTITY_LIMIT", status: 422 });
    const limitCart = await callTool(limitClient.client, "view_cart");
    expect(limitCart.data.cart.items[0].qty).toBe(20);
  });

  it("enforces backend diet (veg, nonveg, jain) and allergen profile guardrails", async () => {
    // Vegetarian user cannot add a non-veg dish, but can add a veg dish.
    const vegUser = await signup(backend.url, { diet: "veg", allergens: [] });
    const veg = await openClient(mcp, vegUser.token);
    const nonVeg = await callTool(veg.client, "add_to_cart", { dishId: "D1473" });
    expect(nonVeg.isError).toBe(true);
    expect(nonVeg.error).toMatchObject({
      code: "DIET_RESTRICTION",
      status: 422,
      details: { dishId: "D1473", profileDiet: "veg", vegType: "nonveg" },
    });
    const vegOk = await callTool(veg.client, "add_to_cart", { dishId: "D1472" });
    expect(vegOk.isError).toBe(false);

    // Vegetarian users are also blocked from egg dishes (not only non-veg).
    const eggBlocked = await callTool(veg.client, "add_to_cart", { dishId: "D1452" });
    expect(eggBlocked.isError).toBe(true);
    expect(eggBlocked.error).toMatchObject({
      code: "DIET_RESTRICTION",
      status: 422,
      details: { dishId: "D1452", profileDiet: "veg", vegType: "egg" },
    });

    // Jain user can only order dishes marked Jain-friendly (none at R059).
    const jainUser = await signup(backend.url, { diet: "jain", allergens: [] });
    const jain = await openClient(mcp, jainUser.token);
    const jainBlocked = await callTool(jain.client, "add_to_cart", { dishId: "D1472" });
    expect(jainBlocked.isError).toBe(true);
    expect(jainBlocked.error).toMatchObject({
      code: "DIET_RESTRICTION",
      status: 422,
      details: { dishId: "D1472", profileDiet: "jain", jainFriendly: false },
    });

    // Allergen user (soy) cannot add D1472 (soy), message names the allergen.
    const soyUser = await signup(backend.url, { diet: "nonveg", allergens: ["soy"] });
    const soy = await openClient(mcp, soyUser.token);
    const soyBlocked = await callTool(soy.client, "add_to_cart", { dishId: "D1472" });
    expect(soyBlocked.isError).toBe(true);
    expect(soyBlocked.error).toMatchObject({
      code: "ALLERGEN_RESTRICTION",
      status: 422,
      details: { dishId: "D1472", matchedAllergens: ["soy"] },
    });
    expect(soyBlocked.error.message).toMatch(/soy/i);
    const soyCart = await callTool(soy.client, "view_cart");
    expect(soyCart.data.cart.items).toEqual([]);

    // Allergen user with dairy allergy can order a dairy-free dish (D0001).
    const dairyUser = await signup(backend.url, { diet: "nonveg", allergens: ["dairy"] });
    const dairy = await openClient(mcp, dairyUser.token);
    const dairyOk = await callTool(dairy.client, "add_to_cart", { dishId: "D0001" });
    expect(dairyOk.isError).toBe(false);
  });

  it("binds confirmations to the cart snapshot and rejects changed-cart confirmations", async () => {
    const user = await signup(backend.url);
    const { client } = await openClient(mcp, user.token);
    await callTool(client, "add_to_cart", { dishId: "D1472", quantity: 1 });
    const preview = await callTool(client, "preview_order");
    const confirmationId = preview.data.preview.confirmationId;
    expect(preview.data.preview.cartSignature).toBe("D1472:1");

    // Change the cart after previewing (1 → 2).
    await callTool(client, "add_to_cart", { dishId: "D1472", quantity: 1 });
    const stale = await callTool(client, "place_order", { confirmationId });
    expect(stale.isError).toBe(true);
    expect(stale.error).toMatchObject({ code: "CONFIRMATION_CART_CHANGED", status: 409 });

    // The stale confirmation was not consumed; a new preview is required and works.
    const orders = await backendJson<{ data: unknown[] }>(backend.url, "GET", "/api/orders", user.token);
    expect(orders.body.data).toHaveLength(0);
    const freshPreview = await callTool(client, "preview_order");
    expect(freshPreview.data.preview.cartSignature).toBe("D1472:2");
    const placed = await callTool(client, "place_order", {
      confirmationId: freshPreview.data.preview.confirmationId,
    });
    expect(placed.isError).toBe(false);
    expect(placed.data.order.items[0].quantity).toBe(2);

    // The cart is now empty, so the old confirmation still cannot place anything.
    const oldAgain = await callTool(client, "place_order", { confirmationId });
    expect(oldAgain.isError).toBe(true);
    expect(oldAgain.error).toMatchObject({ code: "CART_EMPTY", status: 422 });
  });

  it("rejects a genuinely expired confirmation using a real backend with CONFIRMATION_TTL_SECONDS=1", async () => {
    const user = await signup(expiryBackend.url);
    const { client } = await openClient(expiryMcp, user.token);
    await callTool(client, "add_to_cart", { dishId: "D1472", quantity: 1 });
    const preview = await callTool(client, "preview_order");
    const confirmationId = preview.data.preview.confirmationId;
    const expiresAt = Date.parse(preview.data.preview.expiresAt);
    expect(expiresAt - Date.now()).toBeLessThanOrEqual(1_100);

    const waitMs = Math.max(300, expiresAt - Date.now() + 350);
    await new Promise((resolve) => setTimeout(resolve, waitMs));

    const expired = await callTool(client, "place_order", { confirmationId });
    expect(expired.isError).toBe(true);
    expect(expired.error).toMatchObject({ code: "CONFIRMATION_EXPIRED", status: 409 });
    expect(expired.error.message).toMatch(/expired/i);

    const orders = await backendJson<{ data: unknown[] }>(expiryBackend.url, "GET", "/api/orders", user.token);
    expect(orders.body.data).toHaveLength(0);

    // Session is still valid; a fresh preview and placement works.
    const fresh = await callTool(client, "preview_order");
    const placed = await callTool(client, "place_order", {
      confirmationId: fresh.data.preview.confirmationId,
    });
    expect(placed.isError).toBe(false);
    expect(placed.data.order.status).toBe("PLACED");
  });

  it("requires explicit approvedOverLimit: true for totals above INR 2000", async () => {
    const user = await signup(backend.url, { diet: "nonveg", allergens: [] });
    const { client } = await openClient(mcp, user.token);
    // 9 × ₹231 = ₹2079 subtotal; tax 5% = ₹104; free delivery (>= ₹499); total ₹2183 > ₹2000.
    const added = await callTool(client, "add_to_cart", { dishId: "D1472", quantity: 9 });
    expect(added.data.cart.totals).toMatchObject({ subtotal: 2079, deliveryFee: 0, taxes: 104, total: 2183 });
    expect(added.data.cart.totals.approvalRequired).toBe(true);

    const preview = await callTool(client, "preview_order");
    expect(preview.isError).toBe(false);
    expect(preview.data.preview.totals.total).toBe(2183);
    expect(preview.data.preview.approvalRequired).toBe(true);
    expect(preview.data.preview.approvalThreshold).toBe(2000);
    expect(preview.data.nextStep).toMatch(/explicitly approves/i);
    expect(preview.data.nextStep).toContain("approvedOverLimit: true");
    const confirmationId = preview.data.preview.confirmationId;

    // Without explicit approval the order is rejected and nothing is created.
    const denied = await callTool(client, "place_order", { confirmationId });
    expect(denied.isError).toBe(true);
    expect(denied.error).toMatchObject({
      code: "APPROVAL_REQUIRED",
      status: 422,
      details: { total: 2183, approvalThreshold: 2000 },
    });
    const ordersBefore = await backendJson<{ data: unknown[] }>(backend.url, "GET", "/api/orders", user.token);
    expect(ordersBefore.body.data).toHaveLength(0);
    const cartStillFull = await callTool(client, "view_cart");
    expect(cartStillFull.data.cart.items[0].qty).toBe(9);

    // The rejected attempt did not consume the confirmation: explicit approval succeeds.
    const approved = await callTool(client, "place_order", {
      confirmationId,
      approvedOverLimit: true,
    });
    expect(approved.isError).toBe(false);
    expect(approved.data.order).toMatchObject({ status: "PLACED", total: 2183, simulated: true });
    expect(approved.data.order.items[0]).toMatchObject({ dishId: "D1472", quantity: 9, lineTotal: 2079 });
  });

  it("enforces the exact ₹2,000 approval boundary (₹1,999 / ₹2,000 / ₹2,001) through MCP and the real backend", async () => {
    // ₹1,999: D0026 ×7 = ₹1,904 subtotal + ₹95 tax (free delivery) = ₹1,999.
    const below = await signup(backend.url, { diet: "nonveg", allergens: [] });
    const belowMcp = await openClient(mcp, below.token);
    await callTool(belowMcp.client, "add_to_cart", { dishId: "D0026", quantity: 7 });
    const belowPreview = await callTool(belowMcp.client, "preview_order");
    expect(belowPreview.isError).toBe(false);
    expect(belowPreview.data.preview.totals).toMatchObject({ subtotal: 1904, deliveryFee: 0, taxes: 95, total: 1999 });
    expect(belowPreview.data.preview.approvalRequired).toBe(false);
    const belowPlaced = await callTool(belowMcp.client, "place_order", {
      confirmationId: belowPreview.data.preview.confirmationId,
    });
    expect(belowPlaced.isError).toBe(false);
    expect(belowPlaced.data.order).toMatchObject({ status: "PLACED", total: 1999 });

    // ₹2,000 exactly: R023 D0551 ×3 + D0552 ×2 + D0558 ×12 = ₹1,905 + ₹95 tax.
    const equal = await signup(backend.url, { diet: "veg", allergens: [] });
    const equalMcp = await openClient(mcp, equal.token);
    for (const [dishId, quantity] of [
      ["D0551", 3],
      ["D0552", 2],
      ["D0558", 12],
    ] as const) {
      const added = await callTool(equalMcp.client, "add_to_cart", { dishId, quantity });
      expect(added.isError, dishId).toBe(false);
    }
    const equalPreview = await callTool(equalMcp.client, "preview_order");
    expect(equalPreview.isError).toBe(false);
    expect(equalPreview.data.preview.totals).toMatchObject({ subtotal: 1905, deliveryFee: 0, taxes: 95, total: 2000 });
    expect(equalPreview.data.preview.approvalRequired).toBe(false);
    const equalPlaced = await callTool(equalMcp.client, "place_order", {
      confirmationId: equalPreview.data.preview.confirmationId,
    });
    expect(equalPlaced.isError).toBe(false);
    expect(equalPlaced.data.order).toMatchObject({ status: "PLACED", total: 2000 });

    // ₹2,001: R002 D0026 ×4 + D0028 ×2 = ₹1,906 + ₹95 tax.
    const above = await signup(backend.url, { diet: "nonveg", allergens: [] });
    const aboveMcp = await openClient(mcp, above.token);
    await callTool(aboveMcp.client, "add_to_cart", { dishId: "D0026", quantity: 4 });
    await callTool(aboveMcp.client, "add_to_cart", { dishId: "D0028", quantity: 2 });
    const abovePreview = await callTool(aboveMcp.client, "preview_order");
    expect(abovePreview.isError).toBe(false);
    expect(abovePreview.data.preview.totals).toMatchObject({ subtotal: 1906, deliveryFee: 0, taxes: 95, total: 2001 });
    expect(abovePreview.data.preview.approvalRequired).toBe(true);
    const aboveDenied = await callTool(aboveMcp.client, "place_order", {
      confirmationId: abovePreview.data.preview.confirmationId,
    });
    expect(aboveDenied.isError).toBe(true);
    expect(aboveDenied.error).toMatchObject({
      code: "APPROVAL_REQUIRED",
      status: 422,
      details: { total: 2001, approvalThreshold: 2000 },
    });
    const abovePlaced = await callTool(aboveMcp.client, "place_order", {
      confirmationId: abovePreview.data.preview.confirmationId,
      approvedOverLimit: true,
    });
    expect(abovePlaced.isError).toBe(false);
    expect(abovePlaced.data.order).toMatchObject({ status: "PLACED", total: 2001 });
    const aboveReused = await callTool(aboveMcp.client, "place_order", {
      confirmationId: abovePreview.data.preview.confirmationId,
      approvedOverLimit: true,
    });
    expect(aboveReused.isError).toBe(true);
    expect(aboveReused.error).toMatchObject({ code: "CONFIRMATION_USED", status: 409 });
  });

  it("tracks simulator-driven status changes and only allows cancellation in PLACED/ACCEPTED", async () => {
    const user = await signup(backend.url);
    const { client } = await openClient(mcp, user.token);

    async function placeSimpleOrder() {
      await callTool(client, "add_to_cart", { dishId: "D1472", quantity: 1 });
      const preview = await callTool(client, "preview_order");
      const placed = await callTool(client, "place_order", {
        confirmationId: preview.data.preview.confirmationId,
      });
      expect(placed.isError).toBe(false);
      return placed.data.order.id as string;
    }

    // Order 1: advance to PREPARING with the backend simulator, then cancellation is rejected.
    const orderId1 = await placeSimpleOrder();
    const sim1 = await backendJson(backend.url, "POST", `/api/orders/${orderId1}/simulate`, user.token, {
      action: "advance",
    });
    expect(sim1.status).toBe(200);
    expect(sim1.body.order.status).toBe("ACCEPTED");
    const sim2 = await backendJson(backend.url, "POST", `/api/orders/${orderId1}/simulate`, user.token, {
      action: "advance",
    });
    expect(sim2.body.order.status).toBe("PREPARING");

    const tracked = await callTool(client, "track_order", { orderId: orderId1 });
    expect(tracked.isError).toBe(false);
    expect(tracked.data.order.status).toBe("PREPARING");
    const simulatorEntries = tracked.data.order.statusHistory.filter((entry: any) => entry.actor === "simulator");
    expect(simulatorEntries.map((entry: any) => entry.status)).toEqual(["ACCEPTED", "PREPARING"]);
    expect(tracked.data.order.statusHistory.every((entry: any) => /Simulated:|simulated/.test(entry.note))).toBe(true);

    const tooLate = await callTool(client, "cancel_order", { orderId: orderId1 });
    expect(tooLate.isError).toBe(true);
    expect(tooLate.error).toMatchObject({
      code: "INVALID_STATE",
      status: 409,
      details: { status: "PREPARING" },
    });
    const stillPreparing = await callTool(client, "track_order", { orderId: orderId1 });
    expect(stillPreparing.data.order.status).toBe("PREPARING");

    // Order 2: ACCEPTED orders can still be cancelled by the customer.
    const orderId2 = await placeSimpleOrder();
    const accept = await backendJson(backend.url, "POST", `/api/orders/${orderId2}/simulate`, user.token, {
      action: "advance",
    });
    expect(accept.body.order.status).toBe("ACCEPTED");
    const cancelOk = await callTool(client, "cancel_order", { orderId: orderId2 });
    expect(cancelOk.isError).toBe(false);
    expect(cancelOk.data.order.status).toBe("CANCELLED");
    expect(cancelOk.data.order.statusHistory.at(-1)).toMatchObject({ status: "CANCELLED", actor: "customer" });
  });

  it("returns clear non-leaking errors for nonexistent orders and unknown tools", async () => {
    const user = await signup(backend.url);
    const { client } = await openClient(mcp, user.token);

    for (const name of ["track_order", "cancel_order"] as const) {
      const missing = await callTool(client, name, { orderId: "TG-NOPE-000000" });
      expect(missing.isError, name).toBe(true);
      expect(missing.error, name).toEqual({ code: "ORDER_NOT_FOUND", message: "Order not found.", status: 404 });
    }

    const unknownTool = (await client.callTool({ name: "get_profile", arguments: {} })) as CallToolResult;
    expect(unknownTool.isError).toBe(true);
    expect(rawText(unknownTool)).toMatch(/Tool get_profile not found/i);
    expect(rawText(unknownTool)).not.toMatch(/stack|at \/|node_modules/i);
  });
});
