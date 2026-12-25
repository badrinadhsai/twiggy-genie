import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createTestContext, signupUser, addToCart, previewOrder, placeOrder } from "./helpers.js";
import { computeTotals } from "../src/utils/pricing.js";
import { haversineKm, estimateTravelMinutes } from "../src/utils/eta.js";

let ctx;
const PUNE_USER = { lat: 18.5204, lng: 73.8567 };
const R059_LOCATION = { lat: 18.478, lng: 73.81146 };

beforeAll(async () => {
  ctx = await createTestContext();
}, 120000);

afterAll(async () => {
  await ctx.close();
});

async function patchCartItem(auth, itemId, quantity) {
  return request(ctx.app)
    .patch(`/api/cart/items/${itemId}`)
    .set("Authorization", auth)
    .send({ quantity });
}

async function getCart(auth) {
  return request(ctx.app).get("/api/cart").set("Authorization", auth);
}

describe("billing rules", () => {
  it("matches the documented delivery, tax and approval thresholds", () => {
    expect(computeTotals([])).toMatchObject({ subtotal: 0, deliveryFee: 0, taxes: 0, total: 0 });
    expect(computeTotals([{ unitPrice: 498, quantity: 1 }])).toMatchObject({
      subtotal: 498,
      deliveryFee: 39,
      taxes: 25,
      total: 562,
      approvalRequired: false,
    });
    expect(computeTotals([{ unitPrice: 499, quantity: 1 }])).toMatchObject({
      subtotal: 499,
      deliveryFee: 0,
      taxes: 25,
      total: 524,
    });
    // The threshold applies to the complete total (subtotal + delivery + tax).
    expect(computeTotals([{ unitPrice: 1905, quantity: 1 }])).toMatchObject({
      taxes: 95,
      deliveryFee: 0,
      total: 2000,
      approvalRequired: false,
    });
    expect(computeTotals([{ unitPrice: 1906, quantity: 1 }])).toMatchObject({
      taxes: 95,
      total: 2001,
      approvalRequired: true,
    });
  });
});

describe("M2 order preview", () => {
  it("requires an authenticated user with a non-empty cart", async () => {
    const unauth = await request(ctx.app).post("/api/orders/preview").send({});
    expect(unauth.status).toBe(401);

    const { auth } = await signupUser(ctx.app);
    const empty = await previewOrder(ctx.app, auth);
    expect(empty.status).toBe(422);
    expect(empty.body.error.code).toBe("CART_EMPTY");
  });

  it("returns server-calculated totals, confirmation ID and ETA with and without location", async () => {
    const { auth } = await signupUser(ctx.app, { allergens: [] });
    await addToCart(ctx.app, auth, "D1472", 2); // ₹231 × 2, prep 30

    const noLocation = await previewOrder(ctx.app, auth);
    expect(noLocation.status).toBe(200);
    const preview = noLocation.body.preview;
    expect(preview.confirmationId).toMatch(/^conf_[0-9a-f]{48}$/);
    expect(new Date(preview.expiresAt).getTime()).toBeGreaterThan(Date.now());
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
      itemCount: 2,
      approvalRequired: false,
    });
    expect(preview.approvalRequired).toBe(false);
    expect(preview.approvalThreshold).toBe(2000);
    expect(preview.simulated).toBe(true);
    expect(preview.cartSignature).toBe("D1472:2");
    expect(preview.eta).toMatchObject({
      formula: "preparation time + estimated travel time",
      prepMinutes: 30,
      travelMinutes: null,
      totalMinutes: 30,
      distanceKm: null,
      needsAddress: true,
      liveTraffic: false,
    });

    const withLocation = await previewOrder(ctx.app, auth, { location: PUNE_USER });
    expect(withLocation.status).toBe(200);
    const distance = haversineKm(PUNE_USER, R059_LOCATION);
    const travel = estimateTravelMinutes(distance, 20);
    expect(withLocation.body.preview.eta).toMatchObject({
      prepMinutes: 30,
      travelMinutes: travel,
      totalMinutes: 30 + travel,
      needsAddress: false,
      liveTraffic: false,
    });
    expect(withLocation.body.preview.eta.distanceKm).toBeCloseTo(distance, 8);

    // Preview does not modify the cart.
    const cart = await getCart(auth);
    expect(cart.body.cart.items[0].qty).toBe(2);

    // Invalid coordinates are rejected.
    const invalidLocation = await previewOrder(ctx.app, auth, { location: { lat: 999, lng: 0 } });
    expect(invalidLocation.status).toBe(400);
  });

  it("flags totals above ₹2,000 for explicit approval", async () => {
    const { auth } = await signupUser(ctx.app, { allergens: [] });
    await addToCart(ctx.app, auth, "D1472", 9); // 2079 + 0 delivery + 104 tax = 2183
    const res = await previewOrder(ctx.app, auth);
    expect(res.status).toBe(200);
    expect(res.body.preview.approvalRequired).toBe(true);
    expect(res.body.preview.totals).toMatchObject({
      subtotal: 2079,
      deliveryFee: 0,
      taxes: 104,
      total: 2183,
      approvalRequired: true,
      approvalThreshold: 2000,
    });
  });
});

describe("M2 order placement and confirmation binding", () => {
  it("places an order with a valid confirmation, clears the cart and records history", async () => {
    const { auth } = await signupUser(ctx.app, { address: "5 Park Street, Pune 411001" });
    await addToCart(ctx.app, auth, "D1472", 2);
    const preview = await previewOrder(ctx.app, auth, { location: PUNE_USER });
    expect(preview.status).toBe(200);

    const placed = await placeOrder(ctx.app, auth, {
      confirmationId: preview.body.preview.confirmationId,
      location: PUNE_USER,
    });
    expect(placed.status).toBe(201);
    const order = placed.body.order;
    expect(order.id).toMatch(/^TG-[A-Z0-9]+-[A-F0-9]{6}$/);
    expect(order).toMatchObject({
      status: "PLACED",
      restaurantId: "R059",
      subtotal: 462,
      deliveryFee: 39,
      taxes: 23,
      total: 524,
      simulated: true,
      deliveryAddress: "5 Park Street, Pune 411001, Pune",
    });
    expect(order.restaurant).toMatchObject({ name: "Grill Cafe 59" });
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
    const travel = preview.body.preview.eta.travelMinutes;
    expect(order.travelMinutes).toBe(travel);
    expect(order.etaMinutes).toBe(30 + travel);
    expect(order.distanceKm).toBeCloseTo(preview.body.preview.eta.distanceKm, 8);
    expect(order.statusHistory).toHaveLength(1);
    expect(order.statusHistory[0]).toMatchObject({
      status: "PLACED",
      actor: "system",
    });
    expect(order.statusHistory[0].at).toBeTruthy();
    expect(order.placedAt).toBeTruthy();

    // Cart is cleared only after successful placement.
    const cart = await getCart(auth);
    expect(cart.body.cart.items).toEqual([]);
    expect(cart.body.cart.restaurantId).toBeNull();
  });

  it("rejects missing, unknown, reused, expired and other users' confirmations", async () => {
    const alice = await signupUser(ctx.app, { allergens: [] });
    const bob = await signupUser(ctx.app, { allergens: [] });
    await addToCart(ctx.app, alice.auth, "D1471", 1);

    const missing = await placeOrder(ctx.app, alice.auth, {});
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe("VALIDATION_ERROR");

    const unknown = await placeOrder(ctx.app, alice.auth, { confirmationId: "conf_does_not_exist_000000" });
    expect(unknown.status).toBe(409);
    expect(unknown.body.error.code).toBe("INVALID_CONFIRMATION");

    const preview = await previewOrder(ctx.app, alice.auth);
    const confirmationId = preview.body.preview.confirmationId;

    // Bob cannot use Alice's confirmation ID even after adding his own dish.
    await addToCart(ctx.app, bob.auth, "D0005", 1);
    const stolen = await placeOrder(ctx.app, bob.auth, { confirmationId });
    expect(stolen.status).toBe(409);
    expect(stolen.body.error.code).toBe("INVALID_CONFIRMATION");
    // Bob's failed attempt did not consume Alice's confirmation.
    const placed = await placeOrder(ctx.app, alice.auth, { confirmationId });
    expect(placed.status).toBe(201);

    const reused = await placeOrder(ctx.app, alice.auth, { confirmationId });
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe("CONFIRMATION_USED");

    // Expired confirmation.
    await addToCart(ctx.app, alice.auth, "D1471", 1);
    const expiring = await previewOrder(ctx.app, alice.auth);
    await ctx.db.query(
      "UPDATE order_confirmations SET expires_at = NOW() - INTERVAL '1 minute' WHERE confirmation_id = $1",
      [expiring.body.preview.confirmationId],
    );
    const expired = await placeOrder(ctx.app, alice.auth, {
      confirmationId: expiring.body.preview.confirmationId,
    });
    expect(expired.status).toBe(409);
    expect(expired.body.error.code).toBe("CONFIRMATION_EXPIRED");
    expect((await getCart(alice.auth)).body.cart.items).toHaveLength(1);
  });

  it("rejects placement when the cart changed after preview", async () => {
    const { auth } = await signupUser(ctx.app, { allergens: [] });
    const added = await addToCart(ctx.app, auth, "D1471", 1);
    const itemId = added.body.cart.items[0].itemId;
    const preview = await previewOrder(ctx.app, auth);
    expect(preview.status).toBe(200);

    await patchCartItem(auth, itemId, 2);
    const changed = await placeOrder(ctx.app, auth, {
      confirmationId: preview.body.preview.confirmationId,
    });
    expect(changed.status).toBe(409);
    expect(changed.body.error.code).toBe("CONFIRMATION_CART_CHANGED");
    expect((await getCart(auth)).body.cart.items[0].qty).toBe(2);

    // Adding another item also invalidates the snapshot.
    const second = await previewOrder(ctx.app, auth);
    await addToCart(ctx.app, auth, "D1472", 1);
    const changedAgain = await placeOrder(ctx.app, auth, {
      confirmationId: second.body.preview.confirmationId,
    });
    expect(changedAgain.status).toBe(409);
    expect(changedAgain.body.error.code).toBe("CONFIRMATION_CART_CHANGED");
  });

  it("requires renewed approval above ₹2,000 without consuming the confirmation", async () => {
    const { auth } = await signupUser(ctx.app, { allergens: [] });
    await addToCart(ctx.app, auth, "D1472", 9);
    const preview = await previewOrder(ctx.app, auth);
    const confirmationId = preview.body.preview.confirmationId;

    const noApproval = await placeOrder(ctx.app, auth, { confirmationId });
    expect(noApproval.status).toBe(422);
    expect(noApproval.body.error.code).toBe("APPROVAL_REQUIRED");
    expect(noApproval.body.error.details).toMatchObject({ total: 2183, approvalThreshold: 2000 });
    // Cart and confirmation are still intact.
    expect((await getCart(auth)).body.cart.items[0].qty).toBe(9);

    const approved = await placeOrder(ctx.app, auth, {
      confirmationId,
      approvedOverLimit: true,
    });
    expect(approved.status).toBe(201);
    expect(approved.body.order).toMatchObject({ total: 2183, status: "PLACED" });
  });

  it("re-validates diet and allergen guardrails before placement", async () => {
    const dietUser = await signupUser(ctx.app, { diet: "veg", allergens: [] });
    await addToCart(ctx.app, dietUser.auth, "D1471", 1);
    const dietPreview = await previewOrder(ctx.app, dietUser.auth);
    expect(dietPreview.status).toBe(200);
    await request(ctx.app)
      .put("/api/profile")
      .set("Authorization", dietUser.auth)
      .send({ diet: "jain" });
    const dietBlocked = await placeOrder(ctx.app, dietUser.auth, {
      confirmationId: dietPreview.body.preview.confirmationId,
    });
    expect(dietBlocked.status).toBe(422);
    expect(dietBlocked.body.error.code).toBe("DIET_RESTRICTION");
    expect((await getCart(dietUser.auth)).body.cart.items).toHaveLength(1);

    const allergyUser = await signupUser(ctx.app, { allergens: [] });
    await addToCart(ctx.app, allergyUser.auth, "D1472", 1);
    const allergyPreview = await previewOrder(ctx.app, allergyUser.auth);
    await request(ctx.app)
      .put("/api/profile")
      .set("Authorization", allergyUser.auth)
      .send({ allergens: ["soy"] });
    const allergyBlocked = await placeOrder(ctx.app, allergyUser.auth, {
      confirmationId: allergyPreview.body.preview.confirmationId,
    });
    expect(allergyBlocked.status).toBe(422);
    expect(allergyBlocked.body.error.code).toBe("ALLERGEN_RESTRICTION");
    // A fresh preview also refuses the incompatible cart.
    const freshPreview = await previewOrder(ctx.app, allergyUser.auth);
    expect(freshPreview.status).toBe(422);
    expect(freshPreview.body.error.code).toBe("ALLERGEN_RESTRICTION");
  });

  it("blocks preview and placement when the restaurant is closed", async () => {
    const { auth } = await signupUser(ctx.app, { allergens: [] });
    await addToCart(ctx.app, auth, "D1471", 1);
    const preview = await previewOrder(ctx.app, auth);
    expect(preview.status).toBe(200);

    await ctx.db.query("UPDATE restaurants SET is_open = FALSE WHERE id = 'R059'");
    try {
      const closedPreview = await previewOrder(ctx.app, auth);
      expect(closedPreview.status).toBe(409);
      expect(closedPreview.body.error.code).toBe("RESTAURANT_CLOSED");

      const closedPlace = await placeOrder(ctx.app, auth, {
        confirmationId: preview.body.preview.confirmationId,
      });
      expect(closedPlace.status).toBe(409);
      expect(closedPlace.body.error.code).toBe("RESTAURANT_CLOSED");
      expect((await getCart(auth)).body.cart.items).toHaveLength(1);
    } finally {
      await ctx.db.query("UPDATE restaurants SET is_open = TRUE WHERE id = 'R059'");
    }
  });
});

describe("M2 order tracking, simulator and cancellation", () => {
  async function placeDishOrder(auth, dishId = "D1471", quantity = 1) {
    await addToCart(ctx.app, auth, dishId, quantity);
    const preview = await previewOrder(ctx.app, auth);
    expect(preview.status).toBe(200);
    const placed = await placeOrder(ctx.app, auth, {
      confirmationId: preview.body.preview.confirmationId,
    });
    expect(placed.status).toBe(201);
    return placed.body.order;
  }

  it("lists and reads only the authenticated user's orders", async () => {
    const alice = await signupUser(ctx.app);
    const bob = await signupUser(ctx.app);
    const order = await placeDishOrder(alice.auth);

    const list = await request(ctx.app).get("/api/orders").set("Authorization", alice.auth);
    expect(list.status).toBe(200);
    expect(list.body.data.map((o) => o.id)).toContain(order.id);
    expect(list.body.data[0].items.length).toBeGreaterThan(0);
    expect(list.body.data[0].statusHistory.length).toBeGreaterThan(0);

    const single = await request(ctx.app)
      .get(`/api/orders/${order.id}`)
      .set("Authorization", alice.auth);
    expect(single.status).toBe(200);
    expect(single.body.order.id).toBe(order.id);

    const bobList = await request(ctx.app).get("/api/orders").set("Authorization", bob.auth);
    expect(bobList.body.data.map((o) => o.id)).not.toContain(order.id);
    expect((await request(ctx.app).get(`/api/orders/${order.id}`).set("Authorization", bob.auth)).status).toBe(404);
    expect((await request(ctx.app).post(`/api/orders/${order.id}/cancel`).set("Authorization", bob.auth)).status).toBe(404);
    expect((await request(ctx.app).post(`/api/orders/${order.id}/simulate`).send({}).set("Authorization", bob.auth)).status).toBe(404);
  });

  it("advances through the fixed lifecycle with persisted history timestamps", async () => {
    const { auth } = await signupUser(ctx.app);
    const order = await placeDishOrder(auth);
    const expectedStatuses = ["ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

    let latest = order;
    for (const expected of expectedStatuses) {
      const res = await request(ctx.app)
        .post(`/api/orders/${order.id}/simulate`)
        .set("Authorization", auth)
        .send({});
      expect(res.status).toBe(200);
      expect(res.body.order.status).toBe(expected);
      expect(res.body.order.simulated).toBe(true);
      expect(res.body.order.statusHistory.at(-1)).toMatchObject({
        status: expected,
        actor: "simulator",
      });
      expect(res.body.order.statusHistory.at(-1).at).toBeTruthy();
      latest = res.body.order;
    }

    expect(latest.statusHistory.map((entry) => entry.status)).toEqual([
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
    ]);
    expect(latest.deliveredAt).toBeTruthy();

    // No transition out of Delivered.
    const afterDelivered = await request(ctx.app)
      .post(`/api/orders/${order.id}/simulate`)
      .set("Authorization", auth)
      .send({});
    expect(afterDelivered.status).toBe(409);
    expect(afterDelivered.body.error.code).toBe("INVALID_STATE");

    // Persisted in the database, not only in the response.
    const persisted = await ctx.db.query(
      "SELECT status FROM orders WHERE id = $1",
      [order.id],
    );
    expect(persisted.rows[0].status).toBe("DELIVERED");
    const historyCount = await ctx.db.query(
      "SELECT COUNT(*)::int AS count FROM order_status_history WHERE order_id = $1",
      [order.id],
    );
    expect(historyCount.rows[0].count).toBe(5);
  });

  it("cancels only from Placed or Accepted and blocks invalid transitions", async () => {
    const { auth } = await signupUser(ctx.app);

    const placedOrder = await placeDishOrder(auth);
    const cancelled = await request(ctx.app)
      .post(`/api/orders/${placedOrder.id}/cancel`)
      .set("Authorization", auth);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.order).toMatchObject({ status: "CANCELLED" });
    expect(cancelled.body.order.cancelledAt).toBeTruthy();
    expect(cancelled.body.order.statusHistory.at(-1)).toMatchObject({
      status: "CANCELLED",
      actor: "customer",
    });

    const again = await request(ctx.app)
      .post(`/api/orders/${placedOrder.id}/cancel`)
      .set("Authorization", auth);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("INVALID_STATE");

    const simulateCancelled = await request(ctx.app)
      .post(`/api/orders/${placedOrder.id}/simulate`)
      .set("Authorization", auth)
      .send({});
    expect(simulateCancelled.status).toBe(409);
    expect(simulateCancelled.body.error.code).toBe("INVALID_STATE");

    // Accepted orders can still be cancelled.
    const acceptedOrder = await placeDishOrder(auth);
    await request(ctx.app)
      .post(`/api/orders/${acceptedOrder.id}/simulate`)
      .set("Authorization", auth)
      .send({});
    const cancelAccepted = await request(ctx.app)
      .post(`/api/orders/${acceptedOrder.id}/cancel`)
      .set("Authorization", auth);
    expect(cancelAccepted.status).toBe(200);
    expect(cancelAccepted.body.order.status).toBe("CANCELLED");

    // From Preparing onwards cancellation is closed.
    const preparingOrder = await placeDishOrder(auth);
    for (let i = 0; i < 2; i += 1) {
      await request(ctx.app)
        .post(`/api/orders/${preparingOrder.id}/simulate`)
        .set("Authorization", auth)
        .send({});
    }
    const cancelPreparing = await request(ctx.app)
      .post(`/api/orders/${preparingOrder.id}/cancel`)
      .set("Authorization", auth);
    expect(cancelPreparing.status).toBe(409);
    expect(cancelPreparing.body.error.code).toBe("INVALID_STATE");
    expect(cancelPreparing.body.error.details).toMatchObject({ status: "PREPARING" });
  });
});
