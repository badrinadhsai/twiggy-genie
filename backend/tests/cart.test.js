import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createTestContext, signupUser, addToCart } from "./helpers.js";

let ctx;

beforeAll(async () => {
  ctx = await createTestContext();
}, 120000);

afterAll(async () => {
  await ctx.close();
});

async function patchItem(auth, itemId, quantity) {
  return request(ctx.app)
    .patch(`/api/cart/items/${itemId}`)
    .set("Authorization", auth)
    .send({ quantity });
}

async function deleteItem(auth, itemId) {
  return request(ctx.app).delete(`/api/cart/items/${itemId}`).set("Authorization", auth);
}

async function getCart(auth) {
  return request(ctx.app).get("/api/cart").set("Authorization", auth);
}

describe("M2 cart operations", () => {
  it("returns an empty cart for a new user and rejects unauthenticated access", async () => {
    const unauth = await request(ctx.app).get("/api/cart");
    expect(unauth.status).toBe(401);

    const { auth } = await signupUser(ctx.app);
    const res = await getCart(auth);
    expect(res.status).toBe(200);
    expect(res.body.cart).toMatchObject({
      restaurantId: null,
      restaurant: null,
      items: [],
    });
    expect(res.body.cart.totals).toMatchObject({
      subtotal: 0,
      deliveryFee: 0,
      taxes: 0,
      total: 0,
      itemCount: 0,
      approvalRequired: false,
    });
  });

  it("adds dishes using original IDs and computes prices on the server", async () => {
    const { auth } = await signupUser(ctx.app);
    const added = await addToCart(ctx.app, auth, "D1471", 1);
    expect(added.status).toBe(201);
    expect(added.body.cart.restaurantId).toBe("R059");
    expect(added.body.cart.restaurant).toMatchObject({ name: "Grill Cafe 59", city: "Pune" });
    expect(added.body.cart.items).toHaveLength(1);
    expect(added.body.cart.items[0]).toMatchObject({
      dishId: "D1471",
      qty: 1,
      lineTotal: 184,
      dish: { name: "Veg Hakka Noodles (Special)", price: 184, veg_type: "veg" },
    });
    // 184 + 39 delivery + round(9.2) tax = 232
    expect(added.body.cart.totals).toMatchObject({
      subtotal: 184,
      deliveryFee: 39,
      taxes: 9,
      total: 232,
      itemCount: 1,
      amountForFreeDelivery: 315,
      approvalRequired: false,
    });

    // Merges into the same line and enforces quantity limits.
    const again = await addToCart(ctx.app, auth, "D1471", 2);
    expect(again.status).toBe(201);
    expect(again.body.cart.items).toHaveLength(1);
    expect(again.body.cart.items[0].qty).toBe(3);
    expect(again.body.cart.totals).toMatchObject({
      subtotal: 552,
      deliveryFee: 0,
      taxes: 28,
      total: 580,
      amountForFreeDelivery: 0,
    });
  });

  it("updates quantity, removes an item and clears the cart", async () => {
    const { auth } = await signupUser(ctx.app);
    const added = await addToCart(ctx.app, auth, "D1471", 1);
    const itemId = added.body.cart.items[0].itemId;

    const patched = await patchItem(auth, itemId, 5);
    expect(patched.status).toBe(200);
    expect(patched.body.cart.items[0]).toMatchObject({ itemId, qty: 5, lineTotal: 920 });
    expect(patched.body.cart.totals).toMatchObject({
      subtotal: 920,
      deliveryFee: 0,
      taxes: 46,
      total: 966,
      itemCount: 5,
    });

    for (const badQuantity of [0, 21, 2.5, "3"]) {
      const bad = await patchItem(auth, itemId, badQuantity);
      expect(bad.status, String(badQuantity)).toBe(400);
    }

    const removed = await deleteItem(auth, itemId);
    expect(removed.status).toBe(200);
    expect(removed.body.cart.items).toEqual([]);
    expect(removed.body.cart.restaurantId).toBeNull();
    expect(removed.body.cart.totals.total).toBe(0);

    // Removing an already removed item is a clean 404.
    expect((await deleteItem(auth, itemId)).status).toBe(404);

    await addToCart(ctx.app, auth, "D1471", 1);
    await addToCart(ctx.app, auth, "D1472", 1);
    const cleared = await request(ctx.app).delete("/api/cart").set("Authorization", auth);
    expect(cleared.status).toBe(200);
    expect(cleared.body.cart.items).toEqual([]);
    expect(cleared.body.cart.totals.total).toBe(0);
  });

  it("rejects unknown dishes, invalid quantities and client-supplied prices", async () => {
    const { auth } = await signupUser(ctx.app);
    const unknown = await addToCart(ctx.app, auth, "D9999", 1);
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe("DISH_NOT_FOUND");

    for (const quantity of [0, 21, -1, 1.5]) {
      const bad = await addToCart(ctx.app, auth, "D1471", quantity);
      expect(bad.status, String(quantity)).toBe(400);
    }

    const priceInjection = await request(ctx.app)
      .post("/api/cart/items")
      .set("Authorization", auth)
      .send({ dishId: "D1471", quantity: 1, price: 1, total: 1 });
    expect(priceInjection.status).toBe(400);
    expect(priceInjection.body.error.code).toBe("VALIDATION_ERROR");

    await addToCart(ctx.app, auth, "D1471", 20);
    const over = await addToCart(ctx.app, auth, "D1471", 1);
    expect(over.status).toBe(422);
    expect(over.body.error.code).toBe("QUANTITY_LIMIT");
  });

  it("enforces the single-kitchen cart rule with an explicit replace option", async () => {
    const { auth } = await signupUser(ctx.app);
    await addToCart(ctx.app, auth, "D1471", 2); // R059

    const conflict = await addToCart(ctx.app, auth, "D0005", 1); // R001
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe("CART_RESTAURANT_CONFLICT");
    expect(conflict.body.error.details).toMatchObject({
      currentRestaurantId: "R059",
      currentRestaurantName: "Grill Cafe 59",
      requestedRestaurantId: "R001",
    });
    expect((await getCart(auth)).body.cart.items[0].dishId).toBe("D1471");

    const replaced = await addToCart(ctx.app, auth, "D0005", 1, { replaceCart: true });
    expect(replaced.status).toBe(201);
    expect(replaced.body.cart.restaurantId).toBe("R001");
    expect(replaced.body.cart.items.map((item) => item.dishId)).toEqual(["D0005"]);
    expect(replaced.body.cart.totals.subtotal).toBe(286);
  });

  it("isolates carts per user and blocks cross-user item changes", async () => {
    const alice = await signupUser(ctx.app, { name: "Alice" });
    const bob = await signupUser(ctx.app, { name: "Bob" });
    const added = await addToCart(ctx.app, alice.auth, "D1471", 1);
    const aliceItemId = added.body.cart.items[0].itemId;

    expect((await getCart(bob.auth)).body.cart.items).toEqual([]);
    expect((await patchItem(bob.auth, aliceItemId, 4)).status).toBe(404);
    expect((await deleteItem(bob.auth, aliceItemId)).status).toBe(404);

    const aliceCart = await getCart(alice.auth);
    expect(aliceCart.body.cart.items[0]).toMatchObject({ itemId: aliceItemId, qty: 1 });

    await addToCart(ctx.app, bob.auth, "D0005", 1);
    expect((await getCart(alice.auth)).body.cart.items.map((i) => i.dishId)).toEqual(["D1471"]);
    expect((await getCart(bob.auth)).body.cart.items.map((i) => i.dishId)).toEqual(["D0005"]);
  });
});

describe("M2 cart guardrails", () => {
  it("enforces vegetarian and Jain diet rules from the profile", async () => {
    const veg = await signupUser(ctx.app, { diet: "veg", allergens: [] });
    const nonVegDish = await addToCart(ctx.app, veg.auth, "D1459", 1); // Kung Pao Chicken
    expect(nonVegDish.status).toBe(422);
    expect(nonVegDish.body.error.code).toBe("DIET_RESTRICTION");

    const eggDish = await addToCart(ctx.app, veg.auth, "D1452", 1); // Egg Fried Rice
    expect(eggDish.status).toBe(422);
    expect(eggDish.body.error.code).toBe("DIET_RESTRICTION");

    const vegDish = await addToCart(ctx.app, veg.auth, "D1471", 1);
    expect(vegDish.status).toBe(201);

    const jain = await signupUser(ctx.app, { diet: "jain", allergens: [] });
    const notJain = await addToCart(ctx.app, jain.auth, "D1472", 1); // veg but jain_friendly=false
    expect(notJain.status).toBe(422);
    expect(notJain.body.error.code).toBe("DIET_RESTRICTION");

    const jainDish = await addToCart(ctx.app, jain.auth, "D0003", 1); // Rava Upma, Jain-friendly
    expect(jainDish.status).toBe(201);
    expect(jainDish.body.cart.items[0].dish).toMatchObject({ jain_friendly: true, veg_type: "veg" });

    const nonVeg = await signupUser(ctx.app, { diet: "nonveg", allergens: [] });
    expect((await addToCart(ctx.app, nonVeg.auth, "D1459", 1)).status).toBe(201);
    expect((await addToCart(ctx.app, nonVeg.auth, "D1471", 1, { replaceCart: true })).status).toBe(201);
  });

  it("enforces allergen exclusions using normalized allergen keys", async () => {
    const peanutUser = await signupUser(ctx.app, { allergens: ["Peanuts"] });
    const blocked = await addToCart(ctx.app, peanutUser.auth, "D1459", 1);
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe("ALLERGEN_RESTRICTION");
    expect(blocked.body.error.details.matchedAllergens).toEqual(["peanut"]);

    const soyUser = await signupUser(ctx.app, { allergens: ["soy"] });
    expect((await addToCart(ctx.app, soyUser.auth, "D1471", 1)).status).toBe(422);

    const treeNutUser = await signupUser(ctx.app, { allergens: ["tree_nut"] });
    expect((await addToCart(ctx.app, treeNutUser.auth, "D1471", 1)).status).toBe(201);

    const dairyUser = await signupUser(ctx.app, { allergens: ["dairy"] });
    expect((await addToCart(ctx.app, dairyUser.auth, "D1471", 1)).status).toBe(201);
    expect((await addToCart(ctx.app, dairyUser.auth, "D1454", 1)).status).toBe(422);
  });

  it("refuses to add dishes from closed restaurants", async () => {
    const { auth } = await signupUser(ctx.app, { allergens: [] });
    const res = await addToCart(ctx.app, auth, "D0301", 1); // Spice Junction 13 is closed
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("RESTAURANT_CLOSED");
    expect((await getCart(auth)).body.cart.items).toEqual([]);
  });
});
