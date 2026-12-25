import { afterEach, describe, expect, it, vi } from "vitest";
import { TOOL_NAMES } from "../../src/tools/index.js";
import { CommerceApiError } from "../../src/utils/errors.js";
import { FakeCommerceApi } from "../helpers/fakeCommerceApi.js";
import {
  connectMcpClient,
  initializeRequestBody,
  parseToolResult,
  rawPost,
  startTestMcpServer,
  type ConnectedClient,
  type TestMcpServer,
} from "../helpers/mcpTestApp.js";

const TOKEN_A = "a".repeat(64);
const TOKEN_B = "b".repeat(64);
const TOKEN_EXPIRED = "e".repeat(64);
const TOKEN_REVOKED = "r".repeat(64);
const TOKEN_INVALID = "f".repeat(64);

const closers: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (closers.length > 0) {
    const close = closers.pop()!;
    await close().catch(() => {});
  }
});

function createFake(): FakeCommerceApi {
  const fake = new FakeCommerceApi();
  fake.addUser(1, "asha@example.com", TOKEN_A, "valid");
  fake.addUser(2, "ravi@example.com", TOKEN_B, "valid");
  fake.addUser(3, "expired@example.com", TOKEN_EXPIRED, "expired");
  fake.addUser(4, "revoked@example.com", TOKEN_REVOKED, "revoked");
  return fake;
}

async function startHarness(overrides: Parameters<typeof startTestMcpServer>[1] = {}) {
  const fake = createFake();
  const server = await startTestMcpServer(fake, overrides);
  closers.push(() => server.close());
  return { fake, server };
}

async function connect(server: TestMcpServer, token = TOKEN_A, sessionId?: string): Promise<ConnectedClient> {
  const connected = await connectMcpClient(server.url, token, sessionId ? { sessionId } : {});
  closers.push(() => connected.client.close());
  return connected;
}

async function expectInvalidParams(promise: Promise<unknown>, fragment?: string | RegExp): Promise<void> {
  // The SDK catches validation/protocol errors and returns a safe isError
  // CallToolResult whose text names the validation problem.
  const result = (await promise) as { isError?: boolean; content?: Array<{ type: string; text?: string }> };
  expect(result.isError).toBe(true);
  const text = (result.content ?? []).map((item) => item.text ?? "").join("\n");
  expect(text).toMatch(/Input validation error|not found/i);
  if (fragment) expect(text).toMatch(fragment);
}

describe("MCP initialization and tool registration", () => {
  it("initializes over Streamable HTTP with the official MCP SDK client", async () => {
    const { fake, server } = await startHarness();
    const { client, transport } = await connect(server, TOKEN_A);

    expect(client.getServerVersion()).toEqual({
      name: "twiggy-genie-mcp-server",
      version: "0.1.0",
    });
    expect(client.getServerCapabilities()).toHaveProperty("tools");
    expect(transport.sessionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(server.mcpApp.sessionCount()).toBe(1);
    expect(fake.callsFor("getMe")[0]?.token).toBe(TOKEN_A);
  });

  it("exposes exactly the eight mandatory tools with typed strict input schemas", async () => {
    const { server } = await startHarness();
    const { client } = await connect(server, TOKEN_A);

    const listed = await client.listTools();
    expect(listed.tools.map((tool) => tool.name).sort()).toEqual([...TOOL_NAMES].sort());
    expect(listed.tools).toHaveLength(8);

    const byName = Object.fromEntries(listed.tools.map((tool) => [tool.name, tool]));
    for (const tool of listed.tools) {
      expect(tool.description, tool.name).toBeTruthy();
      expect(tool.inputSchema.type, tool.name).toBe("object");
      expect(tool.inputSchema.additionalProperties, tool.name).toBe(false);
      // No tool ever accepts a caller-supplied user identity.
      expect(tool.inputSchema.properties ?? {}, tool.name).not.toHaveProperty("userId");
      expect(JSON.stringify(tool.inputSchema), tool.name).not.toContain("userId");
    }

    // search_restaurants filters
    const searchProps = byName.search_restaurants.inputSchema.properties ?? {};
    for (const key of [
      "q",
      "city",
      "cuisine",
      "vegFriendly",
      "priceBand",
      "minRating",
      "status",
      "sort",
      "page",
      "limit",
    ]) {
      expect(searchProps, `search_restaurants.${key}`).toHaveProperty(key);
    }
    expect(searchProps.priceBand).toMatchObject({ type: "integer", minimum: 1, maximum: 3 });
    expect(searchProps.limit).toMatchObject({ type: "integer", minimum: 1, maximum: 100 });
    expect(searchProps.status).toMatchObject({ enum: ["open", "closed"] });
    expect(searchProps.sort).toMatchObject({
      enum: ["recommended", "rating", "price-low", "price-high", "name"],
    });

    // get_menu inputs
    const menuSchema = byName.get_menu.inputSchema;
    expect(menuSchema.required).toContain("restaurantId");
    expect(menuSchema.properties?.restaurantId).toMatchObject({ type: "string" });
    expect(menuSchema.properties).toHaveProperty("vegType");
    expect(menuSchema.properties).toHaveProperty("jainFriendly");
    expect(menuSchema.properties).toHaveProperty("minPrice");
    expect(menuSchema.properties).toHaveProperty("maxPrice");

    // add_to_cart inputs
    const cartSchema = byName.add_to_cart.inputSchema;
    expect(cartSchema.required).toContain("dishId");
    expect(cartSchema.properties?.dishId).toMatchObject({ type: "string" });
    expect(cartSchema.properties?.quantity).toMatchObject({ type: "integer", minimum: 1, maximum: 20 });
    expect(cartSchema.properties?.replaceCart).toMatchObject({ type: "boolean" });

    // view_cart takes no inputs
    expect(byName.view_cart.inputSchema.properties ?? {}).toEqual({});

    // preview_order / place_order
    expect(byName.preview_order.inputSchema.properties).toHaveProperty("location");
    const placeSchema = byName.place_order.inputSchema;
    expect(placeSchema.required).toContain("confirmationId");
    expect(placeSchema.properties?.confirmationId).toMatchObject({ type: "string", minLength: 8, maxLength: 128 });
    expect(placeSchema.properties?.approvedOverLimit).toMatchObject({ type: "boolean" });
    expect(placeSchema.properties).toHaveProperty("location");

    // track_order / cancel_order
    for (const name of ["track_order", "cancel_order"] as const) {
      expect(byName[name].inputSchema.required).toContain("orderId");
      expect(byName[name].inputSchema.properties?.orderId).toMatchObject({ type: "string" });
      expect(byName[name].inputSchema.properties).not.toHaveProperty("userId");
    }

    // Annotations
    expect(byName.search_restaurants.annotations).toMatchObject({ readOnlyHint: true });
    expect(byName.get_menu.annotations).toMatchObject({ readOnlyHint: true });
    expect(byName.view_cart.annotations).toMatchObject({ readOnlyHint: true });
    expect(byName.track_order.annotations).toMatchObject({ readOnlyHint: true });
    expect(byName.place_order.annotations).toMatchObject({ destructiveHint: true });
    expect(byName.cancel_order.annotations).toMatchObject({ destructiveHint: true });
  });

  it("negotiates the protocol and returns a session id on a raw initialize request", async () => {
    const { server } = await startHarness();
    const response = await rawPost(server.url, initializeRequestBody(7), {
      Authorization: `Bearer ${TOKEN_A}`,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("mcp-session-id")).toMatch(/^[0-9a-f-]{36}$/);
    const text = await response.text();
    const dataLine = text
      .split("\n")
      .find((line) => line.startsWith("data: "));
    expect(dataLine).toBeTruthy();
    const message = JSON.parse(dataLine!.slice("data: ".length));
    expect(message.id).toBe(7);
    expect(message.result.serverInfo).toEqual({ name: "twiggy-genie-mcp-server", version: "0.1.0" });
    expect(message.result.capabilities).toHaveProperty("tools");
    expect(message.result.protocolVersion).toBe("2025-06-18");
  });
});

describe("bearer authentication", () => {
  it("rejects missing and malformed Authorization headers with 401 + WWW-Authenticate", async () => {
    const { fake, server } = await startHarness();
    const attempts: Array<Record<string, string>> = [
      {},
      { Authorization: "Basic dXNlcjpwYXNz" },
      { Authorization: "Bearer" },
      { Authorization: "Bearer    " },
      { Authorization: `Token ${TOKEN_A}` },
      { Authorization: "Bearer short" },
      { Authorization: `Bearer ${"x".repeat(600)}` },
    ];
    for (const headers of attempts) {
      const response = await rawPost(server.url, initializeRequestBody(), headers);
      expect(response.status, JSON.stringify(headers)).toBe(401);
      expect(response.headers.get("www-authenticate")).toContain('Bearer error="invalid_token"');
      const body = await response.json();
      expect(body.error).toBe("invalid_token");
      expect(typeof body.error_description).toBe("string");
    }
    // GET and DELETE are also protected.
    const get = await fetch(server.url, { method: "GET" });
    expect(get.status).toBe(401);
    const del = await fetch(server.url, { method: "DELETE" });
    expect(del.status).toBe(401);
    expect(fake.callsFor("searchRestaurants")).toHaveLength(0);
  });

  it("rejects invalid, expired and revoked tokens", async () => {
    const { server } = await startHarness();

    for (const [label, token] of [
      ["invalid", TOKEN_INVALID],
      ["expired", TOKEN_EXPIRED],
      ["revoked", TOKEN_REVOKED],
    ] as const) {
      const response = await rawPost(server.url, initializeRequestBody(), {
        Authorization: `Bearer ${token}`,
      });
      expect(response.status, label).toBe(401);
      expect(response.headers.get("www-authenticate"), label).toContain('error="invalid_token"');
      const body = await response.json();
      expect(body.error, label).toBe("invalid_token");
      expect(body.error_description, label).toMatch(/invalid, expired or revoked/i);

      await expect(connectMcpClient(server.url, token), label).rejects.toThrow();
    }
  });

  it("accepts a valid bearer token and resolves the user through the backend auth service", async () => {
    const { fake, server } = await startHarness();
    const { client } = await connect(server, TOKEN_A);
    const listed = await client.listTools();
    expect(listed.tools).toHaveLength(8);
    expect(fake.callsFor("getMe").every((call) => call.token === TOKEN_A)).toBe(true);
  });

  it("re-validates the token on every MCP request (revocation mid-session is rejected)", async () => {
    const { fake, server } = await startHarness();
    const { client, transport } = await connect(server, TOKEN_A);
    await client.listTools();

    fake.setTokenState(TOKEN_A, "revoked");
    const response = await rawPost(
      server.url,
      { jsonrpc: "2.0", id: 11, method: "tools/list" },
      { Authorization: `Bearer ${TOKEN_A}`, "mcp-session-id": transport.sessionId! },
    );
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body.error).toBe("invalid_token");
  });

  it("fails closed with 503 when the authentication backend is unavailable", async () => {
    const { fake, server } = await startHarness();
    fake.authUnavailable = true;
    const response = await rawPost(server.url, initializeRequestBody(), {
      Authorization: `Bearer ${TOKEN_A}`,
    });
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("5");
    const body = await response.json();
    expect(body.error).toBe("temporarily_unavailable");
  });
});

describe("tool operations against the Commerce API adapter", () => {
  it("search_restaurants forwards filters and returns structured restaurants", async () => {
    const { fake, server } = await startHarness();
    const { client } = await connect(server);

    const result = parseToolResult(
      await client.callTool({
        name: "search_restaurants",
        arguments: { city: "Pune", vegFriendly: true, minRating: 4, limit: 5 },
      }),
    );
    expect(result.isError).toBe(false);
    expect(result.data.restaurants.map((r: any) => r.id)).toEqual(["R059"]);
    expect(result.data.pagination).toEqual({ page: 1, limit: 5, total: 1, totalPages: 1 });
    expect(result.data.facets.cities).toContain("Pune");
    expect(result.data.contentNotice).toMatch(/untrusted/i);
    // Both JSON text content and structuredContent are provided.
    expect(result.raw.structuredContent).toEqual(result.data);
    expect(JSON.parse((result.raw.content[0] as any).text)).toEqual(result.data);

    const call = fake.callsFor("searchRestaurants").at(-1)!;
    expect(call.token).toBe(TOKEN_A);
    expect(call.detail).toEqual({ city: "Pune", vegFriendly: true, minRating: 4, limit: 5 });
  });

  it("get_menu returns restaurant identity and dataset dishes with original IDs", async () => {
    const { fake, server } = await startHarness();
    const { client } = await connect(server);

    const result = parseToolResult(
      await client.callTool({
        name: "get_menu",
        arguments: { restaurantId: "R059", vegType: "veg", maxPrice: 250 },
      }),
    );
    expect(result.isError).toBe(false);
    expect(result.data.restaurant).toMatchObject({ id: "R059", name: "Grill Cafe 59" });
    expect(result.data.categories).toEqual([]);
    expect(result.data.dishes).toHaveLength(1);
    expect(result.data.dishes[0]).toMatchObject({
      id: "D1472",
      name: "Schezwan Fried Rice (Combo)",
      price: 231,
      veg_type: "veg",
      jain_friendly: false,
      allergens: ["soy"],
      prep_minutes: 30,
      rating: 4.9,
    });
    const call = fake.callsFor("getMenu").at(-1)!;
    expect(call.detail).toMatchObject({ restaurantId: "R059", vegType: "veg", maxPrice: 250 });
  });

  it("add_to_cart and view_cart operate on the authenticated user's cart", async () => {
    const { fake, server } = await startHarness();
    const { client } = await connect(server);

    const added = parseToolResult(
      await client.callTool({ name: "add_to_cart", arguments: { dishId: "D1472", quantity: 2 } }),
    );
    expect(added.isError).toBe(false);
    expect(added.data.cart).toMatchObject({
      restaurantId: "R059",
      cartSignature: "D1472:2",
    });
    expect(added.data.cart.items[0]).toMatchObject({ dishId: "D1472", qty: 2, quantity: 2 });
    expect(added.data.cart.totals).toMatchObject({
      subtotal: 462,
      deliveryFee: 39,
      taxes: 23,
      total: 524,
      approvalRequired: false,
    });
    const addCall = fake.callsFor("addToCart").at(-1)!;
    expect(addCall.token).toBe(TOKEN_A);
    expect(addCall.detail).toEqual({ dishId: "D1472", quantity: 2, replaceCart: false });

    const viewed = parseToolResult(await client.callTool({ name: "view_cart", arguments: {} }));
    expect(viewed.isError).toBe(false);
    expect(viewed.data.cart.cartSignature).toBe("D1472:2");

    // Arguments may be omitted entirely for view_cart.
    const viewedWithoutArgs = parseToolResult(await client.callTool({ name: "view_cart" }));
    expect(viewedWithoutArgs.isError).toBe(false);
  });

  it("preview_order returns totals, ETA, approval status and a confirmation without placing an order", async () => {
    const { fake, server } = await startHarness();
    const { client } = await connect(server);
    await client.callTool({ name: "add_to_cart", arguments: { dishId: "D1472", quantity: 2 } });

    const result = parseToolResult(await client.callTool({ name: "preview_order", arguments: {} }));
    expect(result.isError).toBe(false);
    const preview = result.data.preview;
    expect(preview.confirmationId).toMatch(/^conf_[0-9a-f]+$/);
    expect(Date.parse(preview.expiresAt)).toBeGreaterThan(Date.now());
    expect(preview.restaurant).toMatchObject({ id: "R059", name: "Grill Cafe 59" });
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
    expect(preview.totals).toMatchObject({ subtotal: 462, deliveryFee: 39, taxes: 23, total: 524 });
    expect(preview.approvalRequired).toBe(false);
    expect(preview.approvalThreshold).toBe(2000);
    expect(preview.eta).toMatchObject({ prepMinutes: 30, needsAddress: true, totalMinutes: 30 });
    expect(result.data.nextStep).toContain(preview.confirmationId);
    expect(result.data.nextStep).toMatch(/explicitly confirms/i);
    // No order exists yet and the cart is untouched.
    expect(fake.callsFor("placeOrder")).toHaveLength(0);
    const cart = parseToolResult(await client.callTool({ name: "view_cart", arguments: {} }));
    expect(cart.data.cart.cartSignature).toBe("D1472:2");

    const withLocation = parseToolResult(
      await client.callTool({
        name: "preview_order",
        arguments: { location: { lat: 18.5204, lng: 73.8567 } },
      }),
    );
    expect(withLocation.isError).toBe(false);
    expect(withLocation.data.preview.eta).toMatchObject({
      travelMinutes: 12,
      needsAddress: false,
      totalMinutes: 42,
    });
    expect(fake.callsFor("previewOrder").at(-1)?.detail).toEqual({
      location: { lat: 18.5204, lng: 73.8567 },
    });
  });

  it("place_order places only with a valid confirmation and clears the cart", async () => {
    const { fake, server } = await startHarness();
    const { client } = await connect(server);
    await client.callTool({ name: "add_to_cart", arguments: { dishId: "D1472", quantity: 2 } });
    const preview = parseToolResult(await client.callTool({ name: "preview_order", arguments: {} }));
    const confirmationId = preview.data.preview.confirmationId;

    const placed = parseToolResult(
      await client.callTool({ name: "place_order", arguments: { confirmationId } }),
    );
    expect(placed.isError).toBe(false);
    expect(placed.data.order).toMatchObject({
      id: "TG-FAKE-0001",
      status: "PLACED",
      subtotal: 462,
      deliveryFee: 39,
      taxes: 23,
      total: 524,
      simulated: true,
    });
    expect(placed.data.order.items[0]).toMatchObject({ dishId: "D1472", quantity: 2 });
    expect(placed.data.order.statusHistory).toHaveLength(1);
    expect(placed.data.notice).toMatch(/simulated/i);
    expect(fake.callsFor("placeOrder")[0]?.detail).toEqual({
      confirmationId,
      approvedOverLimit: false,
    });

    const cart = parseToolResult(await client.callTool({ name: "view_cart", arguments: {} }));
    expect(cart.data.cart.items).toEqual([]);

    // Reuse is rejected.
    const reused = parseToolResult(
      await client.callTool({ name: "place_order", arguments: { confirmationId } }),
    );
    expect(reused.isError).toBe(true);
    expect(reused.error?.code).toBe("CONFIRMATION_USED");
  });

  it("requires approvedOverLimit for totals above INR 2000 and does not consume the confirmation on failure", async () => {
    const { server } = await startHarness();
    const { client } = await connect(server);
    await client.callTool({ name: "add_to_cart", arguments: { dishId: "D1473", quantity: 7 } });
    const preview = parseToolResult(await client.callTool({ name: "preview_order", arguments: {} }));
    expect(preview.data.preview.totals.total).toBe(2205);
    expect(preview.data.preview.approvalRequired).toBe(true);
    expect(preview.data.nextStep).toMatch(/approvedOverLimit: true/);

    const confirmationId = preview.data.preview.confirmationId;
    const denied = parseToolResult(
      await client.callTool({ name: "place_order", arguments: { confirmationId } }),
    );
    expect(denied.isError).toBe(true);
    expect(denied.error).toMatchObject({
      code: "APPROVAL_REQUIRED",
      status: 422,
      details: { total: 2205, approvalThreshold: 2000 },
    });

    const approved = parseToolResult(
      await client.callTool({
        name: "place_order",
        arguments: { confirmationId, approvedOverLimit: true },
      }),
    );
    expect(approved.isError).toBe(false);
    expect(approved.data.order.total).toBe(2205);
  });

  it("track_order returns status, items and simulator-labelled history; cancel_order cancels eligible orders only", async () => {
    const { fake, server } = await startHarness();
    const { client } = await connect(server);
    async function placeFresh() {
      await client.callTool({ name: "add_to_cart", arguments: { dishId: "D1472", quantity: 2 } });
      const preview = parseToolResult(await client.callTool({ name: "preview_order", arguments: {} }));
      const placed = parseToolResult(
        await client.callTool({
          name: "place_order",
          arguments: { confirmationId: preview.data.preview.confirmationId },
        }),
      );
      return placed.data.order.id as string;
    }

    // Order 1: track, simulate one step, then cancel while ACCEPTED.
    const orderId1 = await placeFresh();
    const tracked = parseToolResult(
      await client.callTool({ name: "track_order", arguments: { orderId: orderId1 } }),
    );
    expect(tracked.isError).toBe(false);
    expect(tracked.data.order).toMatchObject({
      id: orderId1,
      status: "PLACED",
      simulated: true,
      restaurant: { id: "R059", name: "Grill Cafe 59" },
    });
    expect(tracked.data.order.items).toHaveLength(1);
    expect(tracked.data.order.statusHistory[0]).toMatchObject({ status: "PLACED", actor: "system" });
    expect(typeof tracked.data.order.placedAt).toBe("string");
    expect(tracked.data.tracking).toMatchObject({ simulated: true, simulatorGenerated: true });
    expect(tracked.data.tracking.notice).toMatch(/simulator/i);

    fake.advanceOrder(orderId1);
    const afterAdvance = parseToolResult(
      await client.callTool({ name: "track_order", arguments: { orderId: orderId1 } }),
    );
    expect(afterAdvance.data.order.status).toBe("ACCEPTED");
    expect(afterAdvance.data.order.statusHistory.at(-1)).toMatchObject({
      status: "ACCEPTED",
      actor: "simulator",
    });

    const cancelled = parseToolResult(
      await client.callTool({ name: "cancel_order", arguments: { orderId: orderId1 } }),
    );
    expect(cancelled.isError).toBe(false);
    expect(cancelled.data.order).toMatchObject({ id: orderId1, status: "CANCELLED" });
    expect(cancelled.data.order.cancelledAt).toEqual(expect.any(String));
    expect(cancelled.data.order.statusHistory.at(-1)).toMatchObject({
      status: "CANCELLED",
      actor: "customer",
    });
    expect(cancelled.data.notice).toMatch(/simulated/i);

    const cancelAgain = parseToolResult(
      await client.callTool({ name: "cancel_order", arguments: { orderId: orderId1 } }),
    );
    expect(cancelAgain.isError).toBe(true);
    expect(cancelAgain.error?.code).toBe("INVALID_STATE");

    // Order 2: cancel is rejected once the kitchen is PREPARING.
    const orderId2 = await placeFresh();
    fake.advanceOrder(orderId2);
    fake.advanceOrder(orderId2);
    const tracked2 = parseToolResult(
      await client.callTool({ name: "track_order", arguments: { orderId: orderId2 } }),
    );
    expect(tracked2.data.order.status).toBe("PREPARING");
    const tooLate = parseToolResult(
      await client.callTool({ name: "cancel_order", arguments: { orderId: orderId2 } }),
    );
    expect(tooLate.isError).toBe(true);
    expect(tooLate.error).toMatchObject({
      code: "INVALID_STATE",
      status: 409,
      details: { status: "PREPARING" },
    });
  });
});

describe("strict input validation", () => {
  it("rejects forged userId and other unknown arguments before any backend call", async () => {
    const { fake, server } = await startHarness();
    const { client } = await connect(server);

    await expectInvalidParams(
      client.callTool({ name: "add_to_cart", arguments: { dishId: "D1472", userId: 2 } }),
      /Unrecognized key|userId/i,
    );
    await expectInvalidParams(
      client.callTool({ name: "view_cart", arguments: { userId: 2 } }),
      /Unrecognized key|userId/i,
    );
    await expectInvalidParams(
      client.callTool({ name: "place_order", arguments: { confirmationId: "conf_1234567890", approved: true } }),
      /Unrecognized key|approved/i,
    );
    await expectInvalidParams(
      client.callTool({ name: "track_order", arguments: { orderId: "TG-FAKE-0001", userId: 2 } }),
    );
    await expectInvalidParams(
      client.callTool({ name: "search_restaurants", arguments: { userId: 2 } }),
    );
    expect(fake.callsFor("addToCart")).toHaveLength(0);
    expect(fake.callsFor("placeOrder")).toHaveLength(0);
    expect(fake.callsFor("getOrder")).toHaveLength(0);
  });

  it("validates every tool's input types and bounds", async () => {
    const { server } = await startHarness();
    const { client } = await connect(server);

    // search_restaurants
    await expectInvalidParams(client.callTool({ name: "search_restaurants", arguments: { limit: 101 } }));
    await expectInvalidParams(client.callTool({ name: "search_restaurants", arguments: { limit: 0 } }));
    await expectInvalidParams(client.callTool({ name: "search_restaurants", arguments: { priceBand: 4 } }));
    await expectInvalidParams(client.callTool({ name: "search_restaurants", arguments: { minRating: 6 } }));
    await expectInvalidParams(client.callTool({ name: "search_restaurants", arguments: { status: "maybe" } }));
    await expectInvalidParams(client.callTool({ name: "search_restaurants", arguments: { sort: "fastest" } }));
    await expectInvalidParams(client.callTool({ name: "search_restaurants", arguments: { page: 0 } }));

    // get_menu
    await expectInvalidParams(client.callTool({ name: "get_menu", arguments: {} }));
    await expectInvalidParams(client.callTool({ name: "get_menu", arguments: { restaurantId: "" } }));
    await expectInvalidParams(client.callTool({ name: "get_menu", arguments: { restaurantId: "R059", vegType: "meat" } }));
    await expectInvalidParams(
      client.callTool({ name: "get_menu", arguments: { restaurantId: "R059", minPrice: 300, maxPrice: 100 } }),
      /minPrice cannot be greater than maxPrice/,
    );

    // add_to_cart
    await expectInvalidParams(client.callTool({ name: "add_to_cart", arguments: {} }));
    await expectInvalidParams(client.callTool({ name: "add_to_cart", arguments: { dishId: "D1472", quantity: 0 } }));
    await expectInvalidParams(client.callTool({ name: "add_to_cart", arguments: { dishId: "D1472", quantity: 21 } }));
    await expectInvalidParams(client.callTool({ name: "add_to_cart", arguments: { dishId: "D1472", quantity: 1.5 } }));
    await expectInvalidParams(client.callTool({ name: "add_to_cart", arguments: { dishId: "D1472", quantity: "2" } }));

    // preview_order
    await expectInvalidParams(
      client.callTool({ name: "preview_order", arguments: { location: { lat: 91, lng: 0 } } }),
    );
    await expectInvalidParams(
      client.callTool({ name: "preview_order", arguments: { location: { lat: 18.5, lng: 200 } } }),
    );
    await expectInvalidParams(
      client.callTool({ name: "preview_order", arguments: { location: { lat: 18.5 } } }),
    );

    // place_order
    await expectInvalidParams(client.callTool({ name: "place_order", arguments: {} }));
    await expectInvalidParams(client.callTool({ name: "place_order", arguments: { confirmationId: "short" } }));
    await expectInvalidParams(
      client.callTool({ name: "place_order", arguments: { confirmationId: "conf_1234567890", approvedOverLimit: "yes" } }),
    );

    // track_order / cancel_order
    await expectInvalidParams(client.callTool({ name: "track_order", arguments: {} }));
    await expectInvalidParams(client.callTool({ name: "cancel_order", arguments: { orderId: "" } }));
  });

  it("rejects unknown tool names", async () => {
    const { server } = await startHarness();
    const { client } = await connect(server);
    await expectInvalidParams(client.callTool({ name: "get_profile", arguments: {} }), /not found/i);
  });

  it("rejects diet, allergen, profile and confirmation tampering arguments before any backend call", async () => {
    const { fake, server } = await startHarness();
    const { client } = await connect(server);

    await expectInvalidParams(
      client.callTool({ name: "add_to_cart", arguments: { dishId: "D1472", diet: "nonveg" } }),
      /Unrecognized key|diet/i,
    );
    await expectInvalidParams(
      client.callTool({ name: "add_to_cart", arguments: { dishId: "D1472", allergens: [] } }),
      /Unrecognized key|allergens/i,
    );
    await expectInvalidParams(
      client.callTool({ name: "add_to_cart", arguments: { dishId: "D1472", profile: { diet: "nonveg" } } }),
      /Unrecognized key|profile/i,
    );
    await expectInvalidParams(
      client.callTool({ name: "search_restaurants", arguments: { confirmationId: "conf_forged_12345678" } }),
      /Unrecognized key|confirmationId/i,
    );
    await expectInvalidParams(
      client.callTool({ name: "preview_order", arguments: { confirmationId: "conf_forged_12345678" } }),
      /Unrecognized key|confirmationId/i,
    );
    await expectInvalidParams(
      client.callTool({ name: "place_order", arguments: { confirmationId: "conf_forged_12345678", userId: 2 } }),
      /Unrecognized key|userId/i,
    );
    await expectInvalidParams(
      client.callTool({ name: "cancel_order", arguments: { orderId: "TG-FAKE-0001", approvedOverLimit: true } }),
      /Unrecognized key|approvedOverLimit/i,
    );

    expect(fake.callsFor("addToCart")).toHaveLength(0);
    expect(fake.callsFor("searchRestaurants")).toHaveLength(0);
    expect(fake.callsFor("previewOrder")).toHaveLength(0);
    expect(fake.callsFor("placeOrder")).toHaveLength(0);
    expect(fake.callsFor("cancelOrder")).toHaveLength(0);
  });
});

describe("error handling", () => {
  const cases: Array<{
    code: string;
    status: number;
    method: Parameters<FakeCommerceApi["failNext"]>[0];
    tool: string;
    args: Record<string, unknown>;
  }> = [
    { code: "RESTAURANT_NOT_FOUND", status: 404, method: "getMenu", tool: "get_menu", args: { restaurantId: "R404" } },
    { code: "DISH_NOT_FOUND", status: 404, method: "addToCart", tool: "add_to_cart", args: { dishId: "D9999" } },
    { code: "RESTAURANT_CLOSED", status: 409, method: "addToCart", tool: "add_to_cart", args: { dishId: "D0900" } },
    { code: "DIET_RESTRICTION", status: 422, method: "addToCart", tool: "add_to_cart", args: { dishId: "D1474" } },
    { code: "ALLERGEN_RESTRICTION", status: 422, method: "addToCart", tool: "add_to_cart", args: { dishId: "D1472" } },
    { code: "CART_RESTAURANT_CONFLICT", status: 409, method: "addToCart", tool: "add_to_cart", args: { dishId: "D0001" } },
    { code: "QUANTITY_LIMIT", status: 422, method: "addToCart", tool: "add_to_cart", args: { dishId: "D1472", quantity: 20 } },
    { code: "CART_EMPTY", status: 422, method: "previewOrder", tool: "preview_order", args: {} },
    { code: "APPROVAL_REQUIRED", status: 422, method: "placeOrder", tool: "place_order", args: { confirmationId: "conf_1234567890abcdef" } },
    { code: "INVALID_CONFIRMATION", status: 409, method: "placeOrder", tool: "place_order", args: { confirmationId: "conf_1234567890abcdef" } },
    { code: "CONFIRMATION_EXPIRED", status: 409, method: "placeOrder", tool: "place_order", args: { confirmationId: "conf_1234567890abcdef" } },
    { code: "CONFIRMATION_USED", status: 409, method: "placeOrder", tool: "place_order", args: { confirmationId: "conf_1234567890abcdef" } },
    { code: "CONFIRMATION_CART_CHANGED", status: 409, method: "placeOrder", tool: "place_order", args: { confirmationId: "conf_1234567890abcdef" } },
    { code: "ORDER_NOT_FOUND", status: 404, method: "getOrder", tool: "track_order", args: { orderId: "TG-MISSING" } },
    { code: "INVALID_STATE", status: 409, method: "cancelOrder", tool: "cancel_order", args: { orderId: "TG-MISSING" } },
  ];

  it("maps every documented backend error to a structured MCP tool error (code, message, details, status)", async () => {
    const { fake, server } = await startHarness();
    const { client } = await connect(server);

    for (const testCase of cases) {
      const details = { marker: testCase.code };
      fake.failNext(
        testCase.method,
        new CommerceApiError(testCase.status, testCase.code, `Message for ${testCase.code}`, details),
      );
      const result = parseToolResult(
        await client.callTool({ name: testCase.tool, arguments: testCase.args }),
      );
      expect(result.isError, testCase.code).toBe(true);
      expect(result.raw.content[0]).toMatchObject({ type: "text" });
      expect(result.error, testCase.code).toEqual({
        code: testCase.code,
        message: `Message for ${testCase.code}`,
        details,
        status: testCase.status,
      });
      // No bearer token or stack trace ever appears in a tool error.
      const text = (result.raw.content[0] as any).text as string;
      expect(text, testCase.code).not.toContain(TOKEN_A);
      expect(text, testCase.code).not.toContain("at ");
      expect(text, testCase.code).not.toContain("stack");
    }
  });

  it("maps backend 401 responses during a tool call to an UNAUTHORIZED tool error", async () => {
    const { fake, server } = await startHarness();
    const { client } = await connect(server);
    fake.failNext("getCart", new CommerceApiError(401, "UNAUTHORIZED", "Your session is invalid or has expired."));
    const result = parseToolResult(await client.callTool({ name: "view_cart", arguments: {} }));
    expect(result.isError).toBe(true);
    expect(result.error).toEqual({
      code: "UNAUTHORIZED",
      message: "Your session is invalid or has expired.",
      status: 401,
    });
  });

  it("hides backend 5xx details behind BACKEND_UNAVAILABLE and never leaks internal error text", async () => {
    const { fake, server } = await startHarness();
    const { client } = await connect(server);

    fake.failNext("getCart", new CommerceApiError(500, "INTERNAL_ERROR", "password=supersecret db exploded"));
    const unavailable = parseToolResult(await client.callTool({ name: "view_cart", arguments: {} }));
    expect(unavailable.isError).toBe(true);
    expect(unavailable.error).toEqual({
      code: "BACKEND_UNAVAILABLE",
      message: "The commerce backend is currently unavailable. Please try again shortly.",
    });
    const unavailableText = (unavailable.raw.content[0] as any).text as string;
    expect(unavailableText).not.toContain("supersecret");
    expect(unavailableText).not.toContain("password");
    expect(unavailableText).not.toContain(TOKEN_A);

    fake.failNext("getCart", new Error("connect ECONNREFUSED postgres://twiggy:secret@127.0.0.1:5432"));
    const internal = parseToolResult(await client.callTool({ name: "view_cart", arguments: {} }));
    expect(internal.isError).toBe(true);
    expect(internal.error).toEqual({
      code: "INTERNAL_ERROR",
      message: "Something went wrong while processing the request.",
    });
    const internalText = (internal.raw.content[0] as any).text as string;
    expect(internalText).not.toContain("ECONNREFUSED");
    expect(internalText).not.toContain("secret");
    expect(internalText).not.toContain("postgres");
  });

  it("surfaces domain errors produced by the in-memory backend for closed kitchens, conflicts and missing records", async () => {
    const { server } = await startHarness();
    const { client } = await connect(server);

    const closed = parseToolResult(
      await client.callTool({ name: "add_to_cart", arguments: { dishId: "D0900" } }),
    );
    expect(closed.error).toMatchObject({ code: "RESTAURANT_CLOSED", status: 409 });

    const unknownDish = parseToolResult(
      await client.callTool({ name: "add_to_cart", arguments: { dishId: "D9999" } }),
    );
    expect(unknownDish.error).toMatchObject({ code: "DISH_NOT_FOUND", status: 404 });

    const unknownRestaurant = parseToolResult(
      await client.callTool({ name: "get_menu", arguments: { restaurantId: "R999" } }),
    );
    expect(unknownRestaurant.error).toMatchObject({ code: "RESTAURANT_NOT_FOUND", status: 404 });

    const emptyPreview = parseToolResult(
      await client.callTool({ name: "preview_order", arguments: {} }),
    );
    expect(emptyPreview.error).toMatchObject({ code: "CART_EMPTY", status: 422 });

    // Invalid / expired / changed-cart confirmations.
    await client.callTool({ name: "add_to_cart", arguments: { dishId: "D1472", quantity: 1 } });
    const invalidConfirmation = parseToolResult(
      await client.callTool({ name: "place_order", arguments: { confirmationId: "conf_doesnotexist0000" } }),
    );
    expect(invalidConfirmation.error).toMatchObject({ code: "INVALID_CONFIRMATION", status: 409 });

    const preview1 = parseToolResult(await client.callTool({ name: "preview_order", arguments: {} }));
    const expiringId = preview1.data.preview.confirmationId;
    await client.callTool({ name: "add_to_cart", arguments: { dishId: "D1473", quantity: 1 } });
    const changed = parseToolResult(
      await client.callTool({ name: "place_order", arguments: { confirmationId: expiringId } }),
    );
    expect(changed.error).toMatchObject({ code: "CONFIRMATION_CART_CHANGED", status: 409 });

    const preview2 = parseToolResult(await client.callTool({ name: "preview_order", arguments: {} }));
    const expiring = preview2.data.preview.confirmationId;
    // Expire via a fresh preview then fake clock manipulation is internal to the fake;
    // use the helper through a preview created on a separate fake-backed app.
    const second = await startHarness();
    const secondClient = (await connect(second.server)).client;
    await secondClient.callTool({ name: "add_to_cart", arguments: { dishId: "D1472", quantity: 1 } });
    const preview3 = parseToolResult(await secondClient.callTool({ name: "preview_order", arguments: {} }));
    const expiredId = preview3.data.preview.confirmationId;
    second.fake.expireConfirmation(expiredId);
    const expired = parseToolResult(
      await secondClient.callTool({ name: "place_order", arguments: { confirmationId: expiredId } }),
    );
    expect(expired.error).toMatchObject({ code: "CONFIRMATION_EXPIRED", status: 409 });
    void expiring;
  });
});

describe("per-user isolation and session ownership", () => {
  it("keeps carts, confirmations and orders scoped to the authenticated user", async () => {
    const { server } = await startHarness();
    const userA = await connect(server, TOKEN_A);
    const userB = await connect(server, TOKEN_B);

    await userA.client.callTool({ name: "add_to_cart", arguments: { dishId: "D1472", quantity: 2 } });
    const cartB = parseToolResult(await userB.client.callTool({ name: "view_cart", arguments: {} }));
    expect(cartB.data.cart.items).toEqual([]);
    expect(cartB.data.cart.restaurantId).toBeNull();

    await userB.client.callTool({ name: "add_to_cart", arguments: { dishId: "D0001", quantity: 1 } });
    const cartA = parseToolResult(await userA.client.callTool({ name: "view_cart", arguments: {} }));
    expect(cartA.data.cart.items.map((item: any) => item.dishId)).toEqual(["D1472"]);
    const cartB2 = parseToolResult(await userB.client.callTool({ name: "view_cart", arguments: {} }));
    expect(cartB2.data.cart.items.map((item: any) => item.dishId)).toEqual(["D0001"]);

    // A confirmation belongs to the user who previewed it.
    const previewA = parseToolResult(await userA.client.callTool({ name: "preview_order", arguments: {} }));
    const confirmationId = previewA.data.preview.confirmationId;
    const stolen = parseToolResult(
      await userB.client.callTool({ name: "place_order", arguments: { confirmationId } }),
    );
    expect(stolen.isError).toBe(true);
    expect(stolen.error?.code).toBe("INVALID_CONFIRMATION");
    expect(JSON.stringify(stolen.raw)).not.toContain("Grill Cafe 59");

    const placed = parseToolResult(
      await userA.client.callTool({ name: "place_order", arguments: { confirmationId } }),
    );
    expect(placed.isError).toBe(false);
    const orderId = placed.data.order.id;

    const trackByB = parseToolResult(
      await userB.client.callTool({ name: "track_order", arguments: { orderId } }),
    );
    expect(trackByB.isError).toBe(true);
    expect(trackByB.error).toEqual({ code: "ORDER_NOT_FOUND", message: "Order not found.", status: 404 });

    const cancelByB = parseToolResult(
      await userB.client.callTool({ name: "cancel_order", arguments: { orderId } }),
    );
    expect(cancelByB.isError).toBe(true);
    expect(cancelByB.error?.code).toBe("ORDER_NOT_FOUND");

    const trackByA = parseToolResult(
      await userA.client.callTool({ name: "track_order", arguments: { orderId } }),
    );
    expect(trackByA.data.order.status).toBe("PLACED");
  });

  it("rejects another user's MCP session id for POST, GET and DELETE", async () => {
    const { server } = await startHarness();
    const userA = await connect(server, TOKEN_A);
    const userB = await connect(server, TOKEN_B);
    const sessionA = userA.transport.sessionId!;
    const sessionB = userB.transport.sessionId!;
    expect(sessionA).not.toBe(sessionB);

    const forgedPost = await rawPost(
      server.url,
      { jsonrpc: "2.0", id: 21, method: "tools/list" },
      { Authorization: `Bearer ${TOKEN_B}`, "mcp-session-id": sessionA },
    );
    expect(forgedPost.status).toBe(403);
    expect((await forgedPost.json()).error.code).toBe(-32003);

    const forgedGet = await fetch(server.url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${TOKEN_B}`,
        "mcp-session-id": sessionA,
        Accept: "text/event-stream",
      },
    });
    expect(forgedGet.status).toBe(403);
    await forgedGet.body?.cancel();

    const forgedDelete = await fetch(server.url, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${TOKEN_B}`, "mcp-session-id": sessionA },
    });
    expect(forgedDelete.status).toBe(403);

    // User A's session is still usable by user A, and user B's by user B.
    expect((await userA.client.listTools()).tools).toHaveLength(8);
    expect((await userB.client.listTools()).tools).toHaveLength(8);
    expect(server.mcpApp.sessionCount()).toBe(2);

    const ownDelete = await fetch(server.url, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${TOKEN_A}`, "mcp-session-id": sessionA },
    });
    expect(ownDelete.status).toBe(200);
    expect(server.mcpApp.sessionCount()).toBe(1);

    const afterDelete = await rawPost(
      server.url,
      { jsonrpc: "2.0", id: 22, method: "tools/list" },
      { Authorization: `Bearer ${TOKEN_A}`, "mcp-session-id": sessionA },
    );
    expect(afterDelete.status).toBe(404);
    expect((await afterDelete.json()).error.code).toBe(-32001);
  });
});

describe("Streamable HTTP transport behaviour", () => {
  it("follows the SDK transport rules for missing/unknown sessions, methods and media types", async () => {
    const { server } = await startHarness();
    const authHeaders = { Authorization: `Bearer ${TOKEN_A}` };

    // POST without session id and without initialize -> 400
    const noSession = await rawPost(
      server.url,
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      authHeaders,
    );
    expect(noSession.status).toBe(400);
    expect((await noSession.json()).error.code).toBe(-32000);

    // Unknown session id -> 404 with JSON-RPC error
    const unknownSession = await rawPost(
      server.url,
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      { ...authHeaders, "mcp-session-id": "11111111-2222-3333-4444-555555555555" },
    );
    expect(unknownSession.status).toBe(404);
    expect((await unknownSession.json()).error).toMatchObject({ code: -32001, message: "Session not found" });

    // GET/DELETE without session id -> 400; unknown session -> 404
    const getNoSession = await fetch(server.url, { method: "GET", headers: authHeaders });
    expect(getNoSession.status).toBe(400);
    await getNoSession.body?.cancel();
    const deleteNoSession = await fetch(server.url, { method: "DELETE", headers: authHeaders });
    expect(deleteNoSession.status).toBe(400);
    await deleteNoSession.body?.cancel();
    const deleteUnknown = await fetch(server.url, {
      method: "DELETE",
      headers: { ...authHeaders, "mcp-session-id": "11111111-2222-3333-4444-555555555555" },
    });
    expect(deleteUnknown.status).toBe(404);
    await deleteUnknown.body?.cancel();

    // Unsupported method -> 405 with Allow
    const put = await fetch(server.url, { method: "PUT", headers: authHeaders });
    expect(put.status).toBe(405);
    expect(put.headers.get("allow")).toBe("GET, POST, DELETE");
    await put.body?.cancel();

    // Wrong content type -> 415
    const wrongType = await fetch(server.url, {
      method: "POST",
      headers: { ...authHeaders, "content-type": "text/plain", accept: "application/json, text/event-stream" },
      body: "{}",
    });
    expect(wrongType.status).toBe(415);
    await wrongType.body?.cancel();

    // Invalid JSON -> 400 parse error (-32700)
    const badJson = await rawPost(server.url, "{not json", authHeaders);
    expect(badJson.status).toBe(400);
    expect((await badJson.json()).error.code).toBe(-32700);

    // Initialization without the required Accept header -> 406 from the SDK transport
    const wrongAccept = await fetch(server.url, {
      method: "POST",
      headers: { ...authHeaders, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(initializeRequestBody()),
    });
    expect(wrongAccept.status).toBe(406);
    await wrongAccept.body?.cancel();

    // Unknown route -> 404 JSON-RPC error
    const unknownRoute = await fetch(new URL("/does-not-exist", server.url));
    expect(unknownRoute.status).toBe(404);
    expect((await unknownRoute.json()).error.code).toBe(-32000);
  });

  it("supports the GET SSE stream with a valid raw session and rejects GET without text/event-stream", async () => {
    const { server } = await startHarness();
    const init = await rawPost(server.url, initializeRequestBody(5), {
      Authorization: `Bearer ${TOKEN_A}`,
    });
    expect(init.status).toBe(200);
    const sessionId = init.headers.get("mcp-session-id")!;
    expect(sessionId).toBeTruthy();
    await init.body?.cancel();

    const badAccept = await fetch(server.url, {
      method: "GET",
      headers: { Authorization: `Bearer ${TOKEN_A}`, "mcp-session-id": sessionId, Accept: "application/json" },
    });
    expect(badAccept.status).toBe(406);
    await badAccept.body?.cancel();

    const controller = new AbortController();
    const stream = await fetch(server.url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${TOKEN_A}`,
        "mcp-session-id": sessionId,
        Accept: "text/event-stream",
      },
      signal: controller.signal,
    });
    expect(stream.status).toBe(200);
    expect(stream.headers.get("content-type")).toContain("text/event-stream");

    // The SDK transport allows one standalone SSE stream per session.
    const second = await fetch(server.url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${TOKEN_A}`,
        "mcp-session-id": sessionId,
        Accept: "text/event-stream",
      },
    });
    expect(second.status).toBe(409);
    await second.body?.cancel();

    controller.abort();
    await stream.body?.cancel().catch(() => {});
  });

  it("expires idle sessions and cleans them up", async () => {
    const { server } = await startHarness({ sessionIdleMs: 150 });
    const { client, transport } = await connect(server, TOKEN_A);
    await client.listTools();
    expect(server.mcpApp.sessionCount()).toBe(1);

    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(server.mcpApp.sessionCount()).toBe(0);

    const response = await rawPost(
      server.url,
      { jsonrpc: "2.0", id: 31, method: "tools/list" },
      { Authorization: `Bearer ${TOKEN_A}`, "mcp-session-id": transport.sessionId! },
    );
    expect(response.status).toBe(404);
    await response.body?.cancel();
  });

  it("serves /health, CORS preflight and exposes the session id header", async () => {
    const { server } = await startHarness();

    const health = await fetch(new URL("/health", server.url));
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({
      status: "ok",
      service: "twiggy-genie-mcp-server",
      transport: "streamable-http",
      endpoint: "/mcp",
    });

    const preflight = await fetch(server.url, {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:6274",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization, content-type, accept, mcp-session-id",
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
    const allowHeaders = preflight.headers.get("access-control-allow-headers")?.toLowerCase() ?? "";
    expect(allowHeaders).toContain("authorization");
    expect(allowHeaders).toContain("mcp-session-id");

    const init = await rawPost(server.url, initializeRequestBody(3), {
      Authorization: `Bearer ${TOKEN_A}`,
      Origin: "http://localhost:6274",
    });
    expect(init.status).toBe(200);
    expect(init.headers.get("mcp-session-id")).toBeTruthy();
    expect(init.headers.get("access-control-expose-headers")?.toLowerCase()).toContain("mcp-session-id");
    await init.body?.cancel();
  });

  it("never logs bearer tokens or authorization headers", async () => {
    const logs: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    });
    try {
      const { server } = await startHarness({ logRequests: true });
      const { client } = await connect(server, TOKEN_A);
      await client.callTool({ name: "search_restaurants", arguments: { q: "Grill" } });
      await client.callTool({ name: "view_cart", arguments: {} });
      // Unauthorized request with a token-shaped value must not be logged either.
      await rawPost(server.url, initializeRequestBody(), { Authorization: `Bearer ${TOKEN_INVALID}` });
    } finally {
      spy.mockRestore();
    }
    const combined = logs.join("\n");
    expect(logs.some((line) => line.includes("POST /mcp"))).toBe(true);
    expect(combined).not.toContain(TOKEN_A);
    expect(combined).not.toContain(TOKEN_INVALID);
    expect(combined.toLowerCase()).not.toContain("authorization");
    expect(combined.toLowerCase()).not.toContain("bearer");
  });
});
