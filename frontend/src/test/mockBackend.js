/**
 * In-memory test double for the Twiggy Genie Express/PostgreSQL backend.
 *
 * Frontend tests run without PostgreSQL, so this module intercepts fetch()
 * and implements the same REST contract and guardrails as the real backend
 * using the bundled dataset. It is test-only code (never bundled at runtime).
 */
import { RESTAURANTS, RESTAURANTS_BY_ID, RESTAURANT_CITIES, RESTAURANT_CUISINES } from "../data/restaurants";
import { DISHES, DISHES_BY_ID } from "../data/dishes";
import {
  buildSearchIndex,
  filterRestaurants,
} from "../utils/restaurantFilters";
import { cartSignature, computeCartTotals, DELIVERY_FEE, TAX_RATE, APPROVAL_THRESHOLD } from "../utils/cartMath";
import { haversineKm, estimateTravelMinutes, DEFAULT_TRAVEL_SPEED_KMH } from "../utils/eta";

const SEARCH_INDEX = buildSearchIndex(RESTAURANTS, DISHES);
const ALL_ALLOWED_ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];
const LIFECYCLE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

let state;

function freshState() {
  return {
    users: new Map(),
    profiles: new Map(),
    sessions: new Map(),
    carts: new Map(),
    confirmations: new Map(),
    orders: [],
    nextUserId: 1,
    nextItemId: 1,
    nextOrderId: 1,
    nextConfirmationId: 1,
    // Phase 5 Genie agent test controls
    genieStatus: { configured: true, provider: "google", model: "gemini-3.5-flash-lite" },
    genieTurns: [],
    geniePreviews: new Map(),
    genieChatRequests: [],
    genieConfirmRequests: [],
  };
}

state = freshState();

export function resetMockDb() {
  state = freshState();
}

/** Exposes mock state for assertions (requests, previews, orders). */
export function getMockState() {
  return state;
}

/** Overrides GET /api/genie/status for a test. */
export function setMockGenieStatus(status) {
  state.genieStatus = { ...status };
}

/** Queues a scripted handler for the next POST /api/genie/chat (returns SSE events). */
export function queueGenieTurn(handler) {
  state.genieTurns.push(handler);
}

/** Builds tool-input-available + tool-output-available/-error events. */
export function agentToolEvents(toolName, input, output, toolCallId = `call_${toolName}`) {
  const events = [{ type: "tool-input-available", toolCallId, toolName, input }];
  if (output && typeof output === "object" && output.__error) {
    events.push({ type: "tool-output-error", toolCallId, errorText: String(output.__error) });
  } else {
    events.push({ type: "tool-output-available", toolCallId, output });
  }
  return events;
}

/** Builds text-start + chunked text-delta + text-end events. */
export function agentTextEvents(text, id = "txt-1") {
  const chunks = String(text).match(/[\s\S]{1,48}/g) ?? [];
  return [
    { type: "text-start", id },
    ...chunks.map((delta) => ({ type: "text-delta", id, delta })),
    { type: "text-end", id },
  ];
}

function futureIso(seconds) {
  return new Date(Date.now() + seconds * 1000).toISOString();
}

function isoNow() {
  return new Date().toISOString();
}

function publicUser(user) {
  return { id: user.id, email: user.email, createdAt: user.createdAt };
}

function tokenFor(userId) {
  const token = `test-token-${userId}-${Math.random().toString(36).slice(2, 10)}`;
  state.sessions.set(token, userId);
  return token;
}

/** Creates a user + profile directly in the mock DB (for seeding tests). */
export function createMockUser(overrides = {}) {
  const id = state.nextUserId++;
  const email = (overrides.email ?? `test.user.${id}@example.com`).toLowerCase();
  const user = { id, email, password: overrides.password ?? "password123", createdAt: isoNow() };
  state.users.set(id, user);
  const profile = {
    userId: id,
    name: overrides.name ?? "Test User",
    email,
    city: overrides.city ?? "Bengaluru",
    address: overrides.address ?? "Flat 402, Lotus Residency, HSR Layout, Bengaluru 560102",
    diet: overrides.diet ?? "nonveg",
    allergens: overrides.allergens ?? [],
    budget: overrides.budget ?? 500,
    updatedAt: isoNow(),
  };
  state.profiles.set(id, profile);
  state.carts.set(id, []);
  const token = tokenFor(id);
  return { token, user: publicUser(user), profile };
}

export function mockUserIdForToken(token) {
  return state.sessions.get(token) ?? null;
}

/** Directly replaces a signed-in user's server cart (for seeding tests). */
export function seedServerCart(token, items = []) {
  const userId = state.sessions.get(token);
  if (!userId) return false;
  state.carts.set(
    userId,
    items
      .filter((item) => DISHES_BY_ID[item.dishId] && item.qty > 0)
      .map((item) => ({ itemId: state.nextItemId++, dishId: item.dishId, qty: Math.min(20, item.qty) })),
  );
  return true;
}

function parseUrl(url) {
  const raw = String(url);
  const withoutOrigin = raw.replace(/^https?:\/\/[^/]+/i, "");
  const [pathPart, queryPart = ""] = withoutOrigin.split("?");
  const path = pathPart.replace(/^\/api(?=\/|$)/, "") || "/";
  const query = Object.fromEntries(new URLSearchParams(queryPart).entries());
  return { path, query };
}

function respond(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    // Mirror real HTTP JSON: every response is a fresh clone, never a live
    // reference to server state (otherwise React state identity checks break).
    json: async () => (payload === undefined ? undefined : JSON.parse(JSON.stringify(payload))),
  };
}

function error(status, code, message, details) {
  return respond(status, { error: { code, message, ...(details ? { details } : {}) } });
}

function authUserId(headers) {
  const auth = headers?.Authorization ?? headers?.authorization ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(String(auth));
  if (!match) return null;
  return state.sessions.get(match[1]) ?? null;
}

function toNumber(value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function cartPayload(userId) {
  const rows = state.carts.get(userId) ?? [];
  const items = rows
    .map((row) => {
      const dish = DISHES_BY_ID[row.dishId];
      if (!dish) return null;
      return {
        itemId: row.itemId,
        dishId: row.dishId,
        qty: row.qty,
        quantity: row.qty,
        lineTotal: dish.price * row.qty,
        dish,
      };
    })
    .filter(Boolean);
  const restaurantId = items[0]?.dish.restaurantId ?? null;
  const restaurant = restaurantId ? RESTAURANTS_BY_ID[restaurantId] : null;
  const totals = {
    ...computeCartTotals(items.map((item) => ({ dishId: item.dishId, qty: item.qty })), DISHES_BY_ID),
    approvalRequired: false,
    approvalThreshold: APPROVAL_THRESHOLD,
  };
  totals.approvalRequired = totals.total > APPROVAL_THRESHOLD;
  return {
    cart: {
      id: userId,
      restaurantId,
      restaurant: restaurant
        ? { id: restaurant.id, slug: restaurant.slug, name: restaurant.name, city: restaurant.city, cuisine: restaurant.cuisine, is_open: restaurant.is_open, isOpen: restaurant.isOpen, open_hours: restaurant.open_hours, hours: restaurant.hours, lat: restaurant.lat, lng: restaurant.lng, price_band: restaurant.price_band }
        : null,
      items,
      totals,
      cartSignature: cartSignature(items.map((item) => ({ dishId: item.dishId, qty: item.qty }))),
    },
  };
}

function guardrailError(profile, dish) {
  const restaurant = RESTAURANTS_BY_ID[dish.restaurantId];
  if (!restaurant?.isOpen) {
    return error(409, "RESTAURANT_CLOSED", `${restaurant?.name ?? "This restaurant"} is closed and cannot accept orders right now.`);
  }
  if (profile.diet === "veg" && dish.veg_type !== "veg") {
    return error(422, "DIET_RESTRICTION", `${dish.name} is not vegetarian.`);
  }
  if (profile.diet === "jain" && !(dish.veg_type === "veg" && dish.jain_friendly)) {
    return error(422, "DIET_RESTRICTION", `${dish.name} is not marked Jain-friendly.`);
  }
  const matched = (dish.allergens ?? []).filter((allergen) => profile.allergens.includes(allergen));
  if (matched.length > 0) {
    return error(422, "ALLERGEN_RESTRICTION", `${dish.name} contains ${matched.join(", ")}, which is on your allergen list.`, {
      matchedAllergens: matched,
    });
  }
  return null;
}

function buildEta(dishes, restaurant, location) {
  const prepMinutes = Math.max(0, ...dishes.map((dish) => Number(dish.prep_minutes ?? dish.prepMinutes ?? 0)));
  const base = {
    formula: "preparation time + estimated travel time",
    prepMinutes,
    travelMinutes: null,
    distanceKm: null,
    totalMinutes: prepMinutes,
    needsAddress: false,
    speedKmh: DEFAULT_TRAVEL_SPEED_KMH,
    method: "haversine",
    liveTraffic: false,
    message: null,
  };
  if (!location || !Number.isFinite(Number(location.lat)) || !Number.isFinite(Number(location.lng))) {
    return {
      ...base,
      needsAddress: true,
      message: "Travel ETA needs an address — share your location to add travel time.",
    };
  }
  const distanceKm = haversineKm(location, { lat: restaurant.lat, lng: restaurant.lng });
  const travelMinutes = estimateTravelMinutes(distanceKm, DEFAULT_TRAVEL_SPEED_KMH);
  return {
    ...base,
    travelMinutes,
    distanceKm,
    totalMinutes: prepMinutes + travelMinutes,
  };
}

function buildPreview(userId, body = {}) {
  const profile = state.profiles.get(userId);
  const rows = state.carts.get(userId) ?? [];
  if (rows.length === 0) return { error: error(422, "CART_EMPTY", "Your cart is empty.") };
  const dishes = rows.map((row) => DISHES_BY_ID[row.dishId]).filter(Boolean);
  for (const dish of dishes) {
    const blocked = guardrailError(profile, dish);
    if (blocked) return { error: blocked };
  }
  const restaurant = RESTAURANTS_BY_ID[dishes[0].restaurantId];
  const items = rows.map((row) => {
    const dish = DISHES_BY_ID[row.dishId];
    return {
      dishId: dish.id,
      name: dish.name,
      unitPrice: dish.price,
      quantity: row.qty,
      lineTotal: dish.price * row.qty,
      vegType: dish.veg_type,
      jainFriendly: dish.jain_friendly,
      allergens: dish.allergens ?? [],
    };
  });
  const totals = {
    ...computeCartTotals(rows.map((row) => ({ dishId: row.dishId, qty: row.qty })), DISHES_BY_ID),
    approvalRequired: false,
    approvalThreshold: APPROVAL_THRESHOLD,
  };
  totals.approvalRequired = totals.total > APPROVAL_THRESHOLD;
  const signature = cartSignature(rows.map((row) => ({ dishId: row.dishId, qty: row.qty })));
  const eta = buildEta(dishes, restaurant, body.location);
  return {
    profile,
    restaurant,
    rows,
    items,
    totals,
    signature,
    eta,
    dishObjects: dishes,
  };
}

function orderItemSnapshot(items) {
  return items.map((item, index) => ({
    id: index + 1,
    dishId: item.dishId,
    name: item.name,
    dish_name: item.name,
    unitPrice: item.unitPrice,
    unit_price: item.unitPrice,
    quantity: item.quantity,
    lineTotal: item.lineTotal,
    line_total: item.lineTotal,
    vegType: item.vegType,
    jainFriendly: item.jainFriendly,
    allergens: item.allergens,
  }));
}

function handleAuth(path, method, body, headers) {
  if (path === "/auth/signup" && method === "POST") {
    const name = String(body?.name ?? "").trim();
    const email = String(body?.email ?? "").trim().toLowerCase();
    const password = String(body?.password ?? "");
    if (name.length < 2) return error(400, "VALIDATION_ERROR", "Name is required.");
    if (!/^\S+@\S+\.\S+$/.test(email)) return error(400, "VALIDATION_ERROR", "A valid email is required.");
    if (password.length < 8) return error(400, "VALIDATION_ERROR", "Password must be at least 8 characters.");
    if ([...state.users.values()].some((user) => user.email === email)) {
      return error(409, "EMAIL_EXISTS", "An account with this email already exists.");
    }
    if (body?.allergens?.some((key) => !ALL_ALLOWED_ALLERGENS.includes(key))) {
      return error(400, "VALIDATION_ERROR", "Unknown allergen key.");
    }
    const id = state.nextUserId++;
    const user = { id, email, password, createdAt: isoNow() };
    state.users.set(id, user);
    const profile = {
      userId: id,
      name,
      email,
      city: String(body?.city ?? "Bengaluru").trim() || "Bengaluru",
      address: String(body?.address ?? "").trim(),
      diet: ["veg", "nonveg", "jain"].includes(body?.diet) ? body.diet : "nonveg",
      allergens: Array.isArray(body?.allergens) ? [...new Set(body.allergens)] : [],
      budget: Number.isInteger(body?.budget) ? body.budget : 500,
      updatedAt: isoNow(),
    };
    state.profiles.set(id, profile);
    state.carts.set(id, []);
    const token = tokenFor(id);
    return respond(201, {
      token,
      tokenType: "Bearer",
      expiresAt: futureIso(24 * 3600),
      user: publicUser(user),
      profile,
    });
  }

  if (path === "/auth/login" && method === "POST") {
    const email = String(body?.email ?? "").trim().toLowerCase();
    const password = String(body?.password ?? "");
    const user = [...state.users.values()].find((entry) => entry.email === email);
    if (!user || user.password !== password) {
      return error(401, "UNAUTHORIZED", "Invalid email or password.");
    }
    const token = tokenFor(user.id);
    return respond(200, {
      token,
      tokenType: "Bearer",
      expiresAt: futureIso(24 * 3600),
      user: publicUser(user),
      profile: state.profiles.get(user.id),
    });
  }

  if (path === "/auth/logout" && method === "POST") {
    const userId = authUserId(headers);
    if (!userId) return error(401, "UNAUTHORIZED", "Sign in to continue.");
    const match = /^Bearer\s+(.+)$/i.exec(String(headers?.Authorization ?? headers?.authorization ?? ""));
    if (match) state.sessions.delete(match[1]);
    return respond(200, { success: true });
  }

  if (path === "/auth/me" && method === "GET") {
    const userId = authUserId(headers);
    if (!userId) return error(401, "UNAUTHORIZED", "Sign in to continue.");
    const user = state.users.get(userId);
    return respond(200, { user: publicUser(user), profile: state.profiles.get(userId) });
  }

  if ((path === "/profile" && method === "GET") || (path === "/profile" && method === "PUT")) {
    const userId = authUserId(headers);
    if (!userId) return error(401, "UNAUTHORIZED", "Sign in to continue.");
    const profile = state.profiles.get(userId);
    if (method === "GET") return respond(200, { profile });
    if (path === "/profile" && method === "PUT") {
      if (!body || typeof body !== "object" || Object.keys(body).length === 0) {
        return error(400, "VALIDATION_ERROR", "Provide at least one profile field.");
      }
      const allowed = ["name", "city", "address", "diet", "allergens", "budget"];
      const unknownKeys = Object.keys(body).filter((key) => !allowed.includes(key));
      if (unknownKeys.length > 0) return error(400, "VALIDATION_ERROR", "Unknown profile field.");
      if (body.diet !== undefined && !["veg", "nonveg", "jain"].includes(body.diet)) {
        return error(400, "VALIDATION_ERROR", "Invalid diet preference.");
      }
      if (body.allergens !== undefined) {
        if (!Array.isArray(body.allergens) || body.allergens.some((key) => !ALL_ALLOWED_ALLERGENS.includes(key))) {
          return error(400, "VALIDATION_ERROR", "Unknown allergen key.");
        }
      }
      if (body.budget !== undefined && (!Number.isInteger(body.budget) || body.budget < 100 || body.budget > 5000)) {
        return error(400, "VALIDATION_ERROR", "Budget must be between 100 and 5000.");
      }
      if (body.name !== undefined && String(body.name).trim().length < 2) {
        return error(400, "VALIDATION_ERROR", "Name is too short.");
      }
      Object.assign(profile, body, body.allergens ? { allergens: [...new Set(body.allergens)] } : {}, {
        updatedAt: isoNow(),
      });
      return respond(200, { profile });
    }
  }

  return null;
}

function handleCatalog(path, method, query) {
  if (path === "/catalog" && method === "GET") {
    return respond(200, {
      restaurants: RESTAURANTS,
      dishes: DISHES,
      cities: RESTAURANT_CITIES,
      cuisines: RESTAURANT_CUISINES,
    });
  }

  if (path === "/restaurants" && method === "GET") {
    const limit = toNumber(query.limit, 20);
    const page = toNumber(query.page, 1);
    if (limit < 1 || limit > 100 || page < 1) {
      return error(400, "VALIDATION_ERROR", "Invalid pagination values.");
    }
    const filters = {
      q: query.q ?? "",
      city: query.city ?? "all",
      cuisine: query.cuisine ?? "all",
      minRating: query.minRating ?? "any",
      priceBand: query.priceBand ?? "any",
      vegFriendly: query.vegFriendly === "true" || query.vegFriendly === "1",
      status: query.status ?? "all",
      sort: query.sort ?? "recommended",
    };
    const filtered = filterRestaurants(RESTAURANTS, SEARCH_INDEX, filters);
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const data = filtered.slice((page - 1) * limit, page * limit);
    return respond(200, {
      data,
      pagination: { page, limit, total, totalPages },
      facets: { cities: RESTAURANT_CITIES, cuisines: RESTAURANT_CUISINES },
    });
  }

  if (path === "/dishes" && method === "GET") {
    const q = String(query.q ?? "").toLowerCase();
    const limit = Math.min(100, toNumber(query.limit, 20));
    let list = DISHES.filter((dish) => {
      if (q && !dish.name.toLowerCase().includes(q)) return false;
      if (query.vegType && dish.veg_type !== query.vegType) return false;
      if (query.jainFriendly === "true" && !dish.jain_friendly) return false;
      if (query.maxPrice && dish.price > Number(query.maxPrice)) return false;
      return true;
    });
    return respond(200, { data: list.slice(0, limit), pagination: { page: 1, limit, total: list.length, totalPages: 1 } });
  }

  const menuMatch = /^\/restaurants\/([^/]+)\/menu$/.exec(path);
  if (menuMatch && method === "GET") {
    const key = decodeURIComponent(menuMatch[1]);
    const restaurant =
      RESTAURANTS_BY_ID[key.toUpperCase()] ??
      RESTAURANTS.find((entry) => entry.slug === key.toLowerCase());
    if (!restaurant) return error(404, "RESTAURANT_NOT_FOUND", "Restaurant not found.");
    let dishes = DISHES.filter((dish) => dish.restaurant_id === restaurant.id);
    if (query.vegType) dishes = dishes.filter((dish) => dish.veg_type === query.vegType);
    if (query.jainFriendly === "true") dishes = dishes.filter((dish) => dish.jain_friendly);
    return respond(200, { restaurant, dishes, categories: [] });
  }

  const restaurantMatch = /^\/restaurants\/([^/]+)$/.exec(path);
  if (restaurantMatch && method === "GET") {
    const key = decodeURIComponent(restaurantMatch[1]);
    const restaurant =
      RESTAURANTS_BY_ID[key.toUpperCase()] ??
      RESTAURANTS.find((entry) => entry.slug === key.toLowerCase());
    if (!restaurant) return error(404, "RESTAURANT_NOT_FOUND", "Restaurant not found.");
    return respond(200, { restaurant });
  }

  const dishMatch = /^\/dishes\/([^/]+)$/.exec(path);
  if (dishMatch && method === "GET") {
    const dish = DISHES_BY_ID[decodeURIComponent(dishMatch[1])];
    if (!dish) return error(404, "DISH_NOT_FOUND", "Dish not found.");
    return respond(200, { dish, restaurant: RESTAURANTS_BY_ID[dish.restaurantId] });
  }

  return null;
}

function handleCart(path, method, body, headers) {
  if (!path.startsWith("/cart")) return null;
  const userId = authUserId(headers);
  if (!userId) return error(401, "UNAUTHORIZED", "Sign in to continue.");
  const profile = state.profiles.get(userId);
  const rows = state.carts.get(userId) ?? [];

  if (path === "/cart" && method === "GET") return respond(200, cartPayload(userId));

  if (path === "/cart" && method === "DELETE") {
    state.carts.set(userId, []);
    return respond(200, cartPayload(userId));
  }

  if (path === "/cart/items" && method === "POST") {
    const dish = DISHES_BY_ID[body?.dishId];
    if (!dish) return error(404, "DISH_NOT_FOUND", "Dish not found.");
    const quantity = toNumber(body?.quantity, 1);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      return error(400, "VALIDATION_ERROR", "Quantity must be between 1 and 20.");
    }
    const blocked = guardrailError(profile, dish);
    if (blocked) return blocked;

    let nextRows = rows;
    if (rows.length > 0) {
      const currentRestaurantId = DISHES_BY_ID[rows[0].dishId]?.restaurantId;
      if (currentRestaurantId && currentRestaurantId !== dish.restaurantId) {
        if (!body?.replaceCart) {
          return error(
            409,
            "CART_RESTAURANT_CONFLICT",
            "Your cart already has items from another kitchen. One restaurant per order.",
            {
              currentRestaurantId,
              currentRestaurantName: RESTAURANTS_BY_ID[currentRestaurantId]?.name,
              requestedRestaurantId: dish.restaurantId,
            },
          );
        }
        nextRows = [];
      }
    }
    const existing = nextRows.find((row) => row.dishId === dish.id);
    if (existing) {
      if (existing.qty + quantity > 20) {
        return error(422, "QUANTITY_LIMIT", "Maximum quantity per dish is 20.");
      }
      existing.qty += quantity;
    } else {
      nextRows = [...nextRows, { itemId: state.nextItemId++, dishId: dish.id, qty: quantity }];
    }
    state.carts.set(userId, nextRows);
    return respond(201, cartPayload(userId));
  }

  const itemMatch = /^\/cart\/items\/(\d+)$/.exec(path);
  if (itemMatch && method === "PATCH") {
    const itemId = Number(itemMatch[1]);
    const row = rows.find((entry) => entry.itemId === itemId);
    if (!row) return error(404, "CART_ITEM_NOT_FOUND", "Cart item not found.");
    const quantity = body?.quantity;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      return error(400, "VALIDATION_ERROR", "Quantity must be between 1 and 20.");
    }
    row.qty = quantity;
    return respond(200, cartPayload(userId));
  }

  if (itemMatch && method === "DELETE") {
    const itemId = Number(itemMatch[1]);
    const nextRows = rows.filter((entry) => entry.itemId !== itemId);
    if (nextRows.length === rows.length) return error(404, "CART_ITEM_NOT_FOUND", "Cart item not found.");
    state.carts.set(userId, nextRows);
    return respond(200, cartPayload(userId));
  }

  return null;
}

// ---- Phase 5: Genie agent (streamed UI message protocol + confirmation) ----

function redactGeniePreview(preview) {
  const { confirmationId: _confirmationId, cartSignature: _cartSignature, ...safe } = preview;
  return safe;
}

function buildGeniePreviewResult(userId, conversationId) {
  const rows = state.carts.get(userId) ?? [];
  if (rows.length === 0) {
    return { error: { status: 422, code: "CART_EMPTY", message: "Your cart is empty." } };
  }
  const profile = state.profiles.get(userId);
  const dishes = rows.map((row) => DISHES_BY_ID[row.dishId]).filter(Boolean);
  for (const dish of dishes) {
    const blocked = guardrailError(profile, dish);
    if (blocked) {
      const restaurant = RESTAURANTS_BY_ID[dish.restaurantId];
      if (!restaurant?.isOpen) {
        return {
          error: {
            status: 409,
            code: "RESTAURANT_CLOSED",
            message: `${restaurant?.name ?? "This restaurant"} is closed and cannot accept orders right now.`,
          },
        };
      }
      return {
        error: {
          status: 422,
          code: profile.diet === "veg" || profile.diet === "jain" ? "DIET_RESTRICTION" : "ALLERGEN_RESTRICTION",
          message: `${dish.name} conflicts with your saved diet or allergens.`,
        },
      };
    }
  }
  const restaurant = RESTAURANTS_BY_ID[dishes[0].restaurantId];
  const items = rows.map((row) => {
    const dish = DISHES_BY_ID[row.dishId];
    return {
      dishId: dish.id,
      name: dish.name,
      unitPrice: dish.price,
      quantity: row.qty,
      lineTotal: dish.price * row.qty,
      vegType: dish.veg_type,
      jainFriendly: dish.jain_friendly,
      allergens: dish.allergens ?? [],
    };
  });
  const totals = {
    ...computeCartTotals(rows.map((row) => ({ dishId: row.dishId, qty: row.qty })), DISHES_BY_ID),
    approvalRequired: false,
    approvalThreshold: APPROVAL_THRESHOLD,
  };
  totals.approvalRequired = totals.total > APPROVAL_THRESHOLD;
  const signature = cartSignature(rows.map((row) => ({ dishId: row.dishId, qty: row.qty })));
  const eta = buildEta(dishes, restaurant, undefined);
  const confirmationId = `conf_genie_${String(state.nextConfirmationId++).padStart(8, "0")}`;
  const expiresAt = futureIso(600);
  const preview = {
    confirmationId,
    expiresAt,
    restaurant: {
      id: restaurant.id,
      slug: restaurant.slug,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      rating: restaurant.rating,
      hours: restaurant.hours,
      isOpen: restaurant.isOpen,
    },
    items,
    totals,
    approvalRequired: totals.approvalRequired,
    approvalThreshold: APPROVAL_THRESHOLD,
    eta,
    cartSignature: signature,
    simulated: true,
    note: "Simulated order preview — no payment is taken.",
  };
  state.geniePreviews.set(`${userId}:${conversationId}`, {
    confirmationId,
    cartSignature: signature,
    total: totals.total,
    approvalRequired: totals.approvalRequired,
    expiresAt,
    status: "pending",
    order: null,
  });
  return { preview: redactGeniePreview(preview) };
}

/** Test helper: creates a server-held preview for the current mock cart. */
export function createMockGeniePreview({ userId, conversationId }) {
  return buildGeniePreviewResult(userId, conversationId);
}

function defaultGenieTurn({ userId, conversationId, messages }) {
  const lastUser = [...messages].reverse().find((message) => message?.role === "user");
  const text = (lastUser?.parts ?? [])
    .filter((part) => part?.type === "text")
    .map((part) => part.text)
    .join(" ");
  const events = [];
  if (/preview|order|checkout|confirm/i.test(text)) {
    events.push(...agentToolEvents("view_cart", {}, cartPayload(userId), "call_view_cart"));
    const built = buildGeniePreviewResult(userId, conversationId);
    if (built.error) {
      events.push(...agentToolEvents("preview_order", {}, { __error: `${built.error.code}: ${built.error.message}` }, "call_preview"));
      events.push(...agentTextEvents(`I couldn't prepare a preview: ${built.error.message} Nothing was placed.`));
    } else {
      events.push(
        ...agentToolEvents("preview_order", {}, { preview: built.preview, nextStep: "Ask the user to confirm." }, "call_preview"),
      );
      events.push({ type: "data-preview", data: { conversationId, preview: built.preview } });
      events.push(
        ...agentTextEvents(
          `Here's your preview from ${built.preview.restaurant.name} — ₹${built.preview.totals.total}. Review it and use "Confirm & place order" if it looks right. Nothing is placed yet.`,
        ),
      );
    }
  } else {
    events.push(...agentToolEvents("search_restaurants", { q: text.slice(0, 40) }, { restaurants: RESTAURANTS.slice(0, 3) }, "call_search"));
    events.push(...agentTextEvents("I searched the catalogue. Ask me for a preview or tell me what you're craving."));
  }
  return events;
}

function sseResponse(events) {
  const payload = `${events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("")}data: [DONE]\n\n`;
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      const mid = Math.max(1, Math.floor(payload.length / 2));
      controller.enqueue(encoder.encode(payload.slice(0, mid)));
      controller.enqueue(encoder.encode(payload.slice(mid)));
      controller.close();
    },
  });
  return {
    ok: true,
    status: 200,
    headers: { "content-type": "text/event-stream" },
    body,
    text: async () => payload,
    json: async () => {
      throw new Error("SSE response is not JSON");
    },
  };
}

async function handleGenie(path, method, body, headers) {
  if (!path.startsWith("/genie")) return null;
  if (path === "/genie/status" && method === "GET") return respond(200, state.genieStatus);
  if (path === "/genie/chat" && method === "GET") return null;

  const userId = authUserId(headers);
  if (!userId) return error(401, "UNAUTHORIZED", "Sign in to continue.");

  if (path === "/genie/chat" && method === "POST") {
    if (!state.genieStatus.configured) {
      return error(503, "AI_NOT_CONFIGURED", "Genie's AI provider is not configured.");
    }
    if (!body || typeof body !== "object") return error(400, "VALIDATION_ERROR", "Invalid body.");
    const unknown = Object.keys(body).filter((key) => !["conversationId", "messages"].includes(key));
    if (unknown.length > 0) return error(400, "VALIDATION_ERROR", "Unknown field.");
    const conversationId = body.conversationId ?? "default";
    if (typeof conversationId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(conversationId)) {
      return error(400, "VALIDATION_ERROR", "Invalid conversationId.");
    }
    if (!Array.isArray(body.messages) || body.messages.length === 0) {
      return error(400, "VALIDATION_ERROR", "messages is required.");
    }
    const authHeader = String(headers?.Authorization ?? headers?.authorization ?? "");
    const token = authHeader.replace(/^Bearer\s+/i, "");
    const request = {
      userId,
      conversationId,
      messages: JSON.parse(JSON.stringify(body.messages)),
      at: Date.now(),
    };
    state.genieChatRequests.push(request);
    const handler = state.genieTurns.shift();
    const context = {
      userId,
      conversationId,
      messages: request.messages,
      token,
      profile: state.profiles.get(userId),
      state,
    };
    const events = handler ? await handler(context) : defaultGenieTurn(context);
    if (events && events.__httpError) {
      const info = events.__httpError;
      return error(info.status ?? 503, info.code ?? "CHAT_FAILED", info.message ?? "Chat failed.");
    }
    return sseResponse(events ?? []);
  }

  if (path === "/genie/confirm" && method === "POST") {
    if (!body || typeof body !== "object") return error(400, "VALIDATION_ERROR", "Invalid body.");
    const unknown = Object.keys(body).filter(
      (key) => !["conversationId", "approvedOverLimit"].includes(key),
    );
    if (unknown.length > 0) return error(400, "VALIDATION_ERROR", "Unknown field.");
    const conversationId = body.conversationId;
    if (typeof conversationId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(conversationId)) {
      return error(400, "VALIDATION_ERROR", "Invalid conversationId.");
    }
    if (body.approvedOverLimit !== undefined && typeof body.approvedOverLimit !== "boolean") {
      return error(400, "VALIDATION_ERROR", "approvedOverLimit must be a boolean.");
    }
    const approvedOverLimit = body.approvedOverLimit === true;
    state.genieConfirmRequests.push({ userId, conversationId, approvedOverLimit });

    const key = `${userId}:${conversationId}`;
    const pending = state.geniePreviews.get(key);
    if (!pending) {
      return error(409, "PREVIEW_REQUIRED", "Preview your order with Genie before confirming it.");
    }
    if (pending.status === "placed") {
      return error(409, "ORDER_ALREADY_PLACED", "This order was already placed.", { order: pending.order });
    }
    if (Date.parse(pending.expiresAt) <= Date.now()) {
      pending.status = "expired";
      return error(409, "CONFIRMATION_EXPIRED", "This preview has expired. Ask Genie to preview the order again.");
    }
    if (pending.approvalRequired && !approvedOverLimit) {
      return error(
        422,
        "APPROVAL_REQUIRED",
        `This order total is above ₹${APPROVAL_THRESHOLD}. Explicitly approve the over-limit amount to place it.`,
        { total: pending.total, approvalThreshold: APPROVAL_THRESHOLD, approvalRequired: true },
      );
    }
    const rowsNow = state.carts.get(userId) ?? [];
    const currentSignature = cartSignature(rowsNow.map((row) => ({ dishId: row.dishId, qty: row.qty })));
    if (rowsNow.length === 0 || currentSignature !== pending.cartSignature) {
      pending.status = "invalidated";
      return error(
        409,
        "PREVIEW_INVALIDATED",
        "Your cart changed after the preview. Ask Genie to preview the order again.",
        { reason: "cart_changed" },
      );
    }

    state.confirmations.set(pending.confirmationId, {
      confirmationId: pending.confirmationId,
      userId,
      cartSignature: pending.cartSignature,
      total: pending.total,
      expiresAt: pending.expiresAt,
      used: false,
    });
    const placed = handleOrders(
      "/orders",
      "POST",
      { confirmationId: pending.confirmationId, approvedOverLimit },
      headers,
    );
    const payload = await placed.json();
    if (!placed.ok) {
      const code = payload?.error?.code;
      if (code === "CONFIRMATION_CART_CHANGED") {
        pending.status = "invalidated";
        return error(
          409,
          "PREVIEW_INVALIDATED",
          "Your cart changed after the preview. Ask Genie to preview the order again.",
          { reason: "cart_changed" },
        );
      }
      return respond(placed.status, payload);
    }
    pending.status = "placed";
    pending.order = payload.order;
    return respond(200, {
      order: payload.order,
      notice: "Order placed in simulated commerce mode.",
    });
  }

  return error(404, "ROUTE_NOT_FOUND", `No route for ${method} ${path}.`);
}

function handleOrders(path, method, body, headers) {
  if (!path.startsWith("/orders")) return null;
  const userId = authUserId(headers);
  if (!userId) return error(401, "UNAUTHORIZED", "Sign in to continue.");
  const profile = state.profiles.get(userId);

  if (path === "/orders/preview" && method === "POST") {
    if (body && typeof body === "object" && Object.keys(body).some((key) => !["location"].includes(key))) {
      return error(400, "VALIDATION_ERROR", "Unknown preview field.");
    }
    const built = buildPreview(userId, body ?? {});
    if (built.error) return built.error;
    const confirmationId = `conf_test_${String(state.nextConfirmationId++).padStart(8, "0")}`;
    const expiresAt = futureIso(600);
    state.confirmations.set(confirmationId, {
      confirmationId,
      userId,
      cartSignature: built.signature,
      total: built.totals.total,
      expiresAt,
      used: false,
    });
    return respond(200, {
      preview: {
        confirmationId,
        expiresAt,
        restaurant: built.restaurant,
        items: built.items,
        totals: built.totals,
        approvalRequired: built.totals.approvalRequired,
        approvalThreshold: APPROVAL_THRESHOLD,
        eta: built.eta,
        cartSignature: built.signature,
        simulated: true,
        note: "Simulated order preview — no payment is taken.",
      },
    });
  }

  if (path === "/orders" && method === "POST") {
    const confirmationId = body?.confirmationId;
    if (!confirmationId || typeof confirmationId !== "string") {
      return error(400, "VALIDATION_ERROR", "confirmationId is required.");
    }
    const confirmation = state.confirmations.get(confirmationId);
    if (!confirmation || confirmation.userId !== userId) {
      return error(409, "INVALID_CONFIRMATION", "Unknown confirmation ID.");
    }
    if (confirmation.used) {
      return error(409, "CONFIRMATION_USED", "This confirmation has already been used.");
    }
    if (new Date(confirmation.expiresAt).getTime() <= Date.now()) {
      return error(409, "CONFIRMATION_EXPIRED", "This confirmation has expired. Preview the order again.");
    }
    const built = buildPreview(userId, body);
    if (built.error) return built.error;
    if (built.signature !== confirmation.cartSignature) {
      return error(409, "CONFIRMATION_CART_CHANGED", "Your cart changed after preview. Request a new preview.");
    }
    if (built.totals.total > APPROVAL_THRESHOLD && !body?.approvedOverLimit) {
      return error(422, "APPROVAL_REQUIRED", `Orders above ₹${APPROVAL_THRESHOLD} need explicit approval.`, {
        total: built.totals.total,
        approvalThreshold: APPROVAL_THRESHOLD,
      });
    }
    confirmation.used = true;
    const restaurant = built.restaurant;
    const placedAt = isoNow();
    const order = {
      id: `TG-TEST-${String(state.nextOrderId++).padStart(4, "0")}`,
      userId,
      restaurantId: restaurant.id,
      restaurant: {
        id: restaurant.id,
        slug: restaurant.slug,
        name: restaurant.name,
        city: restaurant.city,
        cuisine: restaurant.cuisine,
      },
      status: "PLACED",
      subtotal: built.totals.subtotal,
      deliveryFee: built.totals.deliveryFee,
      taxes: built.totals.taxes,
      total: built.totals.total,
      etaMinutes: built.eta.totalMinutes,
      travelMinutes: built.eta.travelMinutes,
      distanceKm: built.eta.distanceKm,
      deliveryAddress: [profile.address, profile.city].filter(Boolean).join(", "),
      simulated: true,
      placedAt,
      deliveredAt: null,
      cancelledAt: null,
      createdAt: placedAt,
      updatedAt: placedAt,
      items: orderItemSnapshot(built.items),
      statusHistory: [{ status: "PLACED", note: "Order placed (simulated).", actor: "system", at: placedAt }],
    };
    state.orders.push(order);
    state.carts.set(userId, []);
    return respond(201, { order });
  }

  if (path === "/orders" && method === "GET") {
    const list = state.orders.filter((order) => order.userId === userId).reverse();
    return respond(200, { data: list });
  }

  const simulateMatch = /^\/orders\/([^/]+)\/simulate$/.exec(path);
  if (simulateMatch && method === "POST") {
    const order = state.orders.find((entry) => entry.id === decodeURIComponent(simulateMatch[1]) && entry.userId === userId);
    if (!order) return error(404, "ORDER_NOT_FOUND", "Order not found.");
    const index = LIFECYCLE.indexOf(order.status);
    if (index < 0 || index >= LIFECYCLE.length - 1) {
      return error(409, "INVALID_STATE", `Cannot advance an order from ${order.status}.`, { status: order.status });
    }
    const next = LIFECYCLE[index + 1];
    order.status = next;
    order.updatedAt = isoNow();
    if (next === "DELIVERED") order.deliveredAt = order.updatedAt;
    order.statusHistory.push({ status: next, note: "Simulated status update.", actor: "simulator", at: order.updatedAt });
    return respond(200, { order });
  }

  const cancelMatch = /^\/orders\/([^/]+)\/cancel$/.exec(path);
  if (cancelMatch && method === "POST") {
    const order = state.orders.find((entry) => entry.id === decodeURIComponent(cancelMatch[1]) && entry.userId === userId);
    if (!order) return error(404, "ORDER_NOT_FOUND", "Order not found.");
    if (!["PLACED", "ACCEPTED"].includes(order.status)) {
      return error(409, "INVALID_STATE", `An order in ${order.status} cannot be cancelled.`, { status: order.status });
    }
    order.status = "CANCELLED";
    order.cancelledAt = isoNow();
    order.updatedAt = order.cancelledAt;
    order.statusHistory.push({ status: "CANCELLED", note: "Cancelled by customer.", actor: "customer", at: order.cancelledAt });
    return respond(200, { order });
  }

  const orderMatch = /^\/orders\/([^/]+)$/.exec(path);
  if (orderMatch && method === "GET") {
    const order = state.orders.find((entry) => entry.id === decodeURIComponent(orderMatch[1]) && entry.userId === userId);
    if (!order) return error(404, "ORDER_NOT_FOUND", "Order not found.");
    return respond(200, { order });
  }

  return null;
}

export async function mockFetch(url, options = {}) {
  const method = String(options.method ?? "GET").toUpperCase();
  const headers = options.headers ?? {};
  let body = {};
  if (typeof options.body === "string" && options.body.length > 0) {
    try {
      body = JSON.parse(options.body);
    } catch {
      return error(400, "INVALID_JSON", "Malformed JSON body.");
    }
  }
  const { path, query } = parseUrl(url);

  if (path === "/health") {
    return respond(200, { status: "ok", service: "twiggy-genie-backend", database: "ok", simulatedCommerce: true });
  }

  const authResult = handleAuth(path, method, body, headers);
  if (authResult) return authResult;
  const catalogResult = handleCatalog(path, method, query);
  if (catalogResult) return catalogResult;
  const cartResult = handleCart(path, method, body, headers);
  if (cartResult) return cartResult;
  const ordersResult = handleOrders(path, method, body, headers);
  if (ordersResult) return ordersResult;
  const genieResult = await handleGenie(path, method, body, headers);
  if (genieResult) return genieResult;

  return error(404, "ROUTE_NOT_FOUND", `No route for ${method} ${path}.`);
}
