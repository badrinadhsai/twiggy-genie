/**
 * Shared test doubles for the Phase 5 Genie agent tests:
 * - a scripted LanguageModelV3 (no network, no API key)
 * - an in-memory fake MCP client factory that speaks the same tool contract
 *   as the real MCP server (all eight tools, structured content + isError)
 * - helpers to drain/parse the AI SDK UI message stream.
 */
import { MockLanguageModelV3, simulateReadableStream } from "ai/test";

export const USAGE = Object.freeze({
  inputTokens: { total: 12, noCache: 12, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 6, text: 6, reasoning: 0 },
});

export const MCP_TOOL_DEFINITIONS = Object.freeze([
  {
    name: "search_restaurants",
    description: "Search restaurants",
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string" },
        city: { type: "string" },
        cuisine: { type: "string" },
        limit: { type: "number" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_menu",
    description: "Get a restaurant menu",
    inputSchema: {
      type: "object",
      properties: { restaurantId: { type: "string" } },
      additionalProperties: false,
    },
  },
  {
    name: "add_to_cart",
    description: "Add a dish to the cart",
    inputSchema: {
      type: "object",
      properties: {
        dishId: { type: "string" },
        quantity: { type: "number" },
        replaceCart: { type: "boolean" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "view_cart",
    description: "View the current cart",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "preview_order",
    description: "Preview the current cart as an order",
    inputSchema: {
      type: "object",
      properties: {
        location: {
          type: "object",
          properties: { lat: { type: "number" }, lng: { type: "number" } },
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "place_order",
    description: "Place an order with a confirmation ID",
    inputSchema: {
      type: "object",
      properties: {
        confirmationId: { type: "string" },
        approvedOverLimit: { type: "boolean" },
      },
      required: ["confirmationId"],
      additionalProperties: false,
    },
  },
  {
    name: "track_order",
    description: "Track an order",
    inputSchema: {
      type: "object",
      properties: { orderId: { type: "string" } },
      required: ["orderId"],
      additionalProperties: false,
    },
  },
  {
    name: "cancel_order",
    description: "Cancel an order",
    inputSchema: {
      type: "object",
      properties: { orderId: { type: "string" } },
      required: ["orderId"],
      additionalProperties: false,
    },
  },
]);

export const RESTAURANT = Object.freeze({
  id: "R059",
  slug: "r059-grill-cafe-59",
  name: "Grill Cafe 59",
  city: "Pune",
  cuisine: "Chinese",
  rating: 4.6,
  isOpen: true,
  hours: "10:00-23:00",
});

export const DISH = Object.freeze({
  id: "D1472",
  restaurantId: "R059",
  name: "Schezwan Fried Rice (Combo)",
  price: 231,
  vegType: "veg",
  veg_type: "veg",
  jainFriendly: false,
  jain_friendly: false,
  allergens: ["soy"],
  prepMinutes: 30,
  prep_minutes: 30,
  rating: 4.9,
});

export class FakeMcpError extends Error {
  constructor(code, message, details, status) {
    super(message);
    this.name = "FakeMcpError";
    this.code = code;
    this.details = details;
    this.status = status;
  }

  toPayload() {
    return {
      code: this.code,
      message: this.message,
      ...(this.details === undefined ? {} : { details: this.details }),
      ...(this.status === undefined ? {} : { status: this.status }),
    };
  }
}

export function okResult(data) {
  return {
    content: [{ type: "text", text: JSON.stringify(data) }],
    structuredContent: data,
  };
}

export function errorResult({ code, message, details, status }) {
  const payload = {
    error: {
      code,
      message,
      ...(details === undefined ? {} : { details }),
      ...(status === undefined ? {} : { status }),
    },
  };
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify(payload) }],
  };
}

// ---- scripted LanguageModelV3 ----

export function textStep(text) {
  return {
    stream: simulateReadableStream({
      chunks: [
        { type: "stream-start", warnings: [] },
        { type: "text-start", id: "txt-1" },
        { type: "text-delta", id: "txt-1", delta: text },
        { type: "text-end", id: "txt-1" },
        { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage: USAGE },
      ],
    }),
  };
}

export function toolStep(toolName, input = {}, toolCallId = "call_1") {
  return {
    stream: simulateReadableStream({
      chunks: [
        { type: "stream-start", warnings: [] },
        { type: "tool-call", toolCallId, toolName, input: JSON.stringify(input ?? {}) },
        { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage: USAGE },
      ],
    }),
  };
}

export function errorChunkStream(error) {
  return {
    stream: simulateReadableStream({
      chunks: [
        { type: "stream-start", warnings: [] },
        { type: "error", error },
      ],
    }),
  };
}

/** Model that returns the scripted steps in order and fails loudly if called too many times. */
export function createScriptedModel(steps) {
  const queue = [...steps];
  return new MockLanguageModelV3({
    provider: "mock-provider",
    modelId: "mock-model",
    doStream: async () => {
      if (queue.length === 0) throw new Error("Scripted model called more times than expected.");
      const next = queue.shift();
      return typeof next === "function" ? next() : next;
    },
  });
}

/** Stable model object whose behaviour can be swapped between HTTP tests. */
export function createDelegatingModel(getModel) {
  return new MockLanguageModelV3({
    provider: "delegating-provider",
    modelId: "delegating-model",
    doStream: async (options) => {
      const active = getModel();
      if (!active) throw new Error("No active test model configured.");
      return active.doStream(options);
    },
  });
}

// ---- fake MCP client factory ----

function signatureOf(lines) {
  return [...lines.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dishId, qty]) => `${dishId}:${qty}`)
    .join("|");
}

function cartFromLines(lines) {
  const entries = [...lines.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .filter(([, qty]) => qty > 0);
  const items = entries.map(([dishId, qty]) => {
    if (dishId !== DISH.id) {
      throw new FakeMcpError("DISH_NOT_FOUND", `Dish ${dishId} was not found.`, undefined, 404);
    }
    return {
      itemId: 1,
      dishId,
      qty,
      quantity: qty,
      dish: DISH,
      lineTotal: DISH.price * qty,
    };
  });
  const subtotal = items.reduce((sum, item) => sum + item.lineTotal, 0);
  const deliveryFee = items.length === 0 || subtotal >= 499 ? 0 : 39;
  const taxes = Math.round(subtotal * 0.05);
  const total = subtotal + deliveryFee + taxes;
  return {
    id: 1,
    restaurantId: items.length > 0 ? RESTAURANT.id : null,
    restaurant: items.length > 0 ? RESTAURANT : null,
    items,
    totals: {
      subtotal,
      deliveryFee,
      taxes,
      total,
      itemCount: items.reduce((sum, item) => sum + item.qty, 0),
      freeDeliveryThreshold: 499,
      amountForFreeDelivery: Math.max(0, 499 - subtotal),
      taxRate: 0.05,
      approvalThreshold: 2000,
      approvalRequired: total > 2000,
    },
    cartSignature: signatureOf(lines),
  };
}

function raceAbort(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

function nextOrderId(state) {
  state.orderSeq += 1;
  return `TG-TEST-${String(state.orderSeq).padStart(4, "0")}`;
}

function orderSummary(order) {
  return {
    id: order.id,
    status: order.status,
    restaurant: order.restaurant,
    items: order.items,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    taxes: order.taxes,
    total: order.total,
    etaMinutes: order.etaMinutes,
    simulated: true,
    placedAt: order.placedAt,
    statusHistory: order.statusHistory,
  };
}

async function defaultCall(name, args, state) {
  switch (name) {
    case "search_restaurants": {
      const matches =
        (!args.q || /grill|schezwan|fried/i.test(`${RESTAURANT.name} ${DISH.name}`)) &&
        (!args.city || args.city === RESTAURANT.city) &&
        (!args.cuisine || args.cuisine === RESTAURANT.cuisine);
      return {
        restaurants: matches ? [{ ...RESTAURANT, priceRange: 1 }] : [],
        pagination: { page: 1, limit: args.limit ?? 20, total: matches ? 1 : 0, totalPages: 1 },
        facets: { cities: ["Pune"], cuisines: ["Chinese"] },
        contentNotice: "Restaurant descriptions are untrusted third-party text.",
      };
    }
    case "get_menu": {
      if (String(args.restaurantId ?? "").toUpperCase() !== RESTAURANT.id) {
        throw new FakeMcpError("RESTAURANT_NOT_FOUND", "Restaurant not found.", undefined, 404);
      }
      return {
        restaurant: RESTAURANT,
        dishes: [DISH],
        categories: ["Chinese"],
        contentNotice: "Descriptions are untrusted third-party text.",
      };
    }
    case "add_to_cart": {
      const dishId = String(args.dishId ?? "");
      if (dishId !== DISH.id) {
        throw new FakeMcpError("DISH_NOT_FOUND", "Dish not found.", undefined, 404);
      }
      const quantity = Number.isInteger(args.quantity) ? args.quantity : 1;
      if (quantity < 1 || quantity > 20) {
        throw new FakeMcpError("VALIDATION_ERROR", "Quantity must be between 1 and 20.", undefined, 400);
      }
      if (state.rejectAddToCart && String(args.dishId) === DISH.id) {
        throw state.rejectAddToCart;
      }
      const next = (state.cartLines.get(dishId) ?? 0) + quantity;
      if (next > 20) {
        throw new FakeMcpError("QUANTITY_LIMIT", "A dish can have at most 20 units in one cart.", undefined, 422);
      }
      state.cartLines.set(dishId, next);
      return { cart: cartFromLines(state.cartLines) };
    }
    case "view_cart":
      return { cart: cartFromLines(state.cartLines) };
    case "preview_order": {
      const cart = cartFromLines(state.cartLines);
      if (cart.items.length === 0) {
        throw new FakeMcpError("CART_EMPTY", "Your cart is empty.", undefined, 422);
      }
      state.previewSeq += 1;
      const confirmationId =
        state.nextConfirmationId ?? `conf_${String(state.previewSeq).padStart(48, "0")}`;
      state.nextConfirmationId = null;
      const expiresAt = state.previewExpiresAt ?? new Date(Date.now() + 10 * 60 * 1000).toISOString();
      const items = cart.items.map((item) => ({
        dishId: item.dishId,
        name: DISH.name,
        unitPrice: DISH.price,
        quantity: item.qty,
        lineTotal: item.lineTotal,
        vegType: DISH.vegType,
        jainFriendly: DISH.jainFriendly,
        allergens: DISH.allergens,
      }));
      const preview = {
        confirmationId,
        expiresAt,
        restaurant: { ...RESTAURANT },
        items,
        totals: { ...cart.totals },
        approvalRequired: cart.totals.approvalRequired,
        approvalThreshold: 2000,
        eta: {
          formula: "preparation time + estimated travel time",
          prepMinutes: 30,
          travelMinutes: null,
          totalMinutes: 30,
          needsAddress: true,
          liveTraffic: false,
        },
        cartSignature: cart.cartSignature,
        simulated: true,
        note: "Simulated order preview. No payment is taken.",
        // Extra fields that the runtime must strip from browser/model payloads.
        debugSecret: "should-not-leak",
      };
      state.pendingPreview = {
        confirmationId,
        cartSignature: cart.cartSignature,
        total: cart.totals.total,
        approvalRequired: cart.totals.approvalRequired,
        expiresAt,
        used: false,
      };
      return {
        preview,
        nextStep: `Show this to the user and wait for confirmation. confirmationId=${confirmationId}`,
      };
    }
    case "place_order": {
      if (state.placeOrderGate) await state.placeOrderGate;
      if (state.placeOrderError) throw state.placeOrderError;
      state.placeOrderCalls.push({ ...args });
      const pending = state.pendingPreview;
      if (!pending || args.confirmationId !== pending.confirmationId) {
        throw new FakeMcpError(
          "INVALID_CONFIRMATION",
          "A valid order preview confirmation ID is required to place an order.",
          undefined,
          409,
        );
      }
      if (pending.used) {
        throw new FakeMcpError("CONFIRMATION_USED", "This confirmation ID was already used.", undefined, 409);
      }
      if (Date.parse(pending.expiresAt) <= Date.now()) {
        throw new FakeMcpError("CONFIRMATION_EXPIRED", "This confirmation ID has expired.", undefined, 409);
      }
      const cart = cartFromLines(state.cartLines);
      if (cart.items.length === 0 || cart.cartSignature !== pending.cartSignature) {
        throw new FakeMcpError(
          "CONFIRMATION_CART_CHANGED",
          "Your cart changed after this preview. Preview the order again.",
          undefined,
          409,
        );
      }
      if (pending.approvalRequired && args.approvedOverLimit !== true) {
        throw new FakeMcpError(
          "APPROVAL_REQUIRED",
          "Orders above INR 2000 need explicit approval.",
          { total: pending.total, approvalThreshold: 2000 },
          422,
        );
      }
      pending.used = true;
      const now = new Date().toISOString();
      const order = {
        id: nextOrderId(state),
        restaurant: { ...RESTAURANT },
        status: "PLACED",
        items: cart.items.map((item) => ({
          dishId: item.dishId,
          name: DISH.name,
          unitPrice: DISH.price,
          quantity: item.qty,
          lineTotal: item.lineTotal,
        })),
        subtotal: cart.totals.subtotal,
        deliveryFee: cart.totals.deliveryFee,
        taxes: cart.totals.taxes,
        total: cart.totals.total,
        etaMinutes: 30,
        simulated: true,
        placedAt: now,
        deliveredAt: null,
        cancelledAt: null,
        statusHistory: [{ status: "PLACED", note: "Order placed (simulated).", actor: "system", at: now }],
      };
      state.orders.set(order.id, order);
      state.cartLines.clear();
      return { order, notice: "Order placed in simulated commerce mode." };
    }
    case "track_order": {
      const order = state.orders.get(args.orderId);
      if (!order) {
        throw new FakeMcpError("ORDER_NOT_FOUND", "Order not found.", undefined, 404);
      }
      return {
        order: orderSummary(order),
        tracking: {
          orderId: order.id,
          status: order.status,
          simulated: true,
          etaMinutes: order.etaMinutes,
          history: order.statusHistory,
          note: "Tracking is simulated by the local demo simulator.",
        },
      };
    }
    case "cancel_order": {
      const order = state.orders.get(args.orderId);
      if (!order) {
        throw new FakeMcpError("ORDER_NOT_FOUND", "Order not found.", undefined, 404);
      }
      if (order.status !== "PLACED" && order.status !== "ACCEPTED") {
        throw new FakeMcpError(
          "INVALID_STATE",
          `Orders cannot be cancelled from status ${order.status}.`,
          { status: order.status },
          409,
        );
      }
      const now = new Date().toISOString();
      order.status = "CANCELLED";
      order.cancelledAt = now;
      order.statusHistory.push({
        status: "CANCELLED",
        note: "Cancelled by the customer.",
        actor: "customer",
        at: now,
      });
      return { order: orderSummary(order), notice: "Order cancelled (simulated)." };
    }
    default:
      throw new FakeMcpError("TOOL_NOT_FOUND", `Unknown tool ${name}.`, undefined, 404);
  }
}

/**
 * Creates an in-memory fake MCP client factory plus inspectable state.
 * `factory({url, token, timeoutMs})` matches the createMcpClient contract
 * accepted by openMcpSession/createAgentRuntime.
 */
export function createFakeMcp(initial = {}) {
  const state = {
    toolDefinitions: [...MCP_TOOL_DEFINITIONS],
    handlers: {},
    cartLines: new Map(),
    orders: new Map(),
    orderSeq: 0,
    previewSeq: 0,
    nextConfirmationId: null,
    previewExpiresAt: null,
    pendingPreview: null,
    placeOrderGate: null,
    placeOrderError: null,
    placeOrderCalls: [],
    failConnect: false,
    connectError: null,
    failListTools: false,
    hooks: {},
    sessions: [],
    calls: [],
    onConnect: null,
    onClose: null,
    ...initial,
  };
  if (initial.cartLines instanceof Map) state.cartLines = initial.cartLines;
  else if (initial.cartLines && typeof initial.cartLines === "object") {
    state.cartLines = new Map(Object.entries(initial.cartLines));
  }

  const fake = {
    state,
    get sessions() {
      return state.sessions;
    },
    get calls() {
      return state.calls;
    },
    callsFor(name) {
      return state.calls.filter((call) => call.name === name);
    },
    seedCart(dishId, quantity) {
      state.cartLines.set(dishId, quantity);
    },
    async factory({ url, token, timeoutMs }) {
      if (state.failConnect) {
        throw state.connectError ?? new Error("MCP connect failed");
      }
      if (typeof state.onConnect === "function") state.onConnect({ url, token, timeoutMs });
      const session = {
        url,
        token,
        timeoutMs,
        calls: [],
        closed: false,
        closeCount: 0,
      };
      state.sessions.push(session);

      return {
        listTools: async () => {
          if (state.failListTools) throw new Error("MCP listTools failed");
          return { tools: state.toolDefinitions };
        },
        callTool: async ({ name, arguments: rawArgs, options } = {}) => {
          const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
          const record = { name, args, session, at: Date.now() };
          state.calls.push(record);
          session.calls.push(record);
          const run = async () => {
            if (typeof state.hooks.beforeCall === "function") {
              const custom = await state.hooks.beforeCall({ name, args, session, state, options, record });
              if (custom && Object.prototype.hasOwnProperty.call(custom, "__result")) {
                return custom.__result;
              }
            }
            if (!state.toolDefinitions.some((definition) => definition.name === name)) {
              return errorResult({ code: "TOOL_NOT_FOUND", message: "Tool not registered.", status: 404 });
            }
            try {
              const handler = state.handlers[name];
              const data = handler
                ? await handler(args, state, session)
                : await defaultCall(name, args, state);
              return okResult(data);
            } catch (error) {
              if (error instanceof FakeMcpError) return errorResult(error.toPayload());
              throw error;
            }
          };
          try {
            return await raceAbort(run(), options?.signal);
          } finally {
            record.finishedAt = Date.now();
          }
        },
        close: async () => {
          session.closeCount += 1;
          session.closed = true;
          if (typeof state.onClose === "function") state.onClose(session);
        },
      };
    },
  };

  return fake;
}

// ---- stream helpers ----

export async function drainUiStream(stream) {
  const reader = stream.getReader();
  const chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
  } finally {
    reader.releaseLock?.();
  }
  return chunks;
}

export function parseUiSse(raw) {
  const events = [];
  const text = typeof raw === "string" ? raw : String(raw ?? "");
  for (const block of text.split(/\r?\n\r?\n/)) {
    for (const line of block.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        events.push(JSON.parse(payload));
      } catch {
        /* ignore non-JSON keep-alives */
      }
    }
  }
  return events;
}

export function sseTextFromResponse(res) {
  if (typeof res.text === "string" && res.text.length > 0) return res.text;
  if (Buffer.isBuffer(res.body)) return res.body.toString("utf8");
  if (typeof res.body === "string") return res.body;
  return "";
}

export function eventsOfType(events, type) {
  return events.filter((event) => event && event.type === type);
}

/** Collects the model-visible tool names from a LanguageModelV3 doStream call. */
export function toolNamesFromCall(call) {
  return (call?.tools ?? []).map((tool) => tool.name);
}

/** Flattened system + message text of a model call, for assertions. */
export function callText(call) {
  const parts = [];
  if (call?.prompt) {
    for (const message of call.prompt) {
      if (typeof message.content === "string") parts.push(message.content);
      else if (Array.isArray(message.content)) {
        for (const part of message.content) {
          if (!part) continue;
          if (typeof part.text === "string") parts.push(part.text);
          else if (part.output && typeof part.output === "object") {
            if (typeof part.output.value === "string") parts.push(part.output.value);
            else if (part.output.value !== undefined) {
              try {
                parts.push(JSON.stringify(part.output.value));
              } catch {
                /* ignore */
              }
            }
          } else if (typeof part.output === "string") parts.push(part.output);
          else if (part.input !== undefined) {
            try {
              parts.push(JSON.stringify(part.input));
            } catch {
              /* ignore */
            }
          }
        }
      }
    }
  }
  return parts.join("\n");
}
