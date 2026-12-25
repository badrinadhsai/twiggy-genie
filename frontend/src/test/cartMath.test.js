import { beforeAll, describe, expect, it } from "vitest";
import {
  APPROVAL_THRESHOLD,
  DELIVERY_FEE,
  FREE_DELIVERY_THRESHOLD,
  TAX_RATE,
  addItemToCart,
  cartSignature,
  computeCartTotals,
  decrementItemInCart,
  replaceDishInCart,
} from "../utils/cartMath";
import { cartReducer } from "../context/CartContext";
import { DISHES, DISHES_BY_ID } from "../data/dishes";
import { RESTAURANTS } from "../data/restaurants";
import { hydrateCatalog } from "../services/catalogStore";

// The pure reducer resolves dishes through the runtime catalogue store, which
// the app fills from GET /api/catalog. Hydrate it from the dataset fixture here.
beforeAll(() => {
  hydrateCatalog({ restaurants: RESTAURANTS, dishes: DISHES });
});

const dishes = {
  a: { id: "a", price: 100 },
  b: { id: "b", price: 250 },
  c: { id: "c", price: 500 },
};
const EMPTY = { restaurantId: null, items: [] };

describe("pricing constants", () => {
  it("match the documented demo assumptions", () => {
    expect(DELIVERY_FEE).toBe(39);
    expect(FREE_DELIVERY_THRESHOLD).toBe(499);
    expect(TAX_RATE).toBe(0.05);
    expect(APPROVAL_THRESHOLD).toBe(2000);
  });
});

describe("computeCartTotals with real dataset dishes", () => {
  it("returns an all-zero bill for an empty cart", () => {
    expect(computeCartTotals([], dishes)).toMatchObject({
      lines: [],
      itemCount: 0,
      subtotal: 0,
      deliveryFee: 0,
      taxes: 0,
      total: 0,
      amountForFreeDelivery: 499,
    });
  });

  it("adds ₹39 delivery and 5% tax below the free-delivery threshold", () => {
    // 1 × Schezwan Fried Rice (Combo), R059, ₹231: tax 11.55 → 12.
    const totals = computeCartTotals([{ dishId: "D1472", qty: 1 }], DISHES_BY_ID);
    expect(DISHES_BY_ID.D1472.price).toBe(231);
    expect(totals.subtotal).toBe(231);
    expect(totals.deliveryFee).toBe(39);
    expect(totals.taxes).toBe(12);
    expect(totals.total).toBe(282);
    expect(totals.amountForFreeDelivery).toBe(268);
    expect(totals.itemCount).toBe(1);
    expect(totals.lines).toHaveLength(1);
    expect(totals.lines[0]).toMatchObject({ dishId: "D1472", qty: 1, lineTotal: 231 });
  });

  it("still charges delivery just below ₹499 and waives it at the threshold", () => {
    // 2 × D1472 = 462: delivery 39, tax 23.1 → 23, total 524.
    const two = computeCartTotals([{ dishId: "D1472", qty: 2 }], DISHES_BY_ID);
    expect(two.subtotal).toBe(462);
    expect(two.deliveryFee).toBe(39);
    expect(two.taxes).toBe(23);
    expect(two.total).toBe(524);
    expect(two.amountForFreeDelivery).toBe(37);

    // 3 × D1472 = 693: delivery free, tax 34.65 → 35, total 728.
    const three = computeCartTotals([{ dishId: "D1472", qty: 3 }], DISHES_BY_ID);
    expect(three.subtotal).toBe(693);
    expect(three.deliveryFee).toBe(0);
    expect(three.taxes).toBe(35);
    expect(three.total).toBe(728);
    expect(three.amountForFreeDelivery).toBe(0);

    const exactly = computeCartTotals([{ dishId: "x", qty: 1 }], { x: { id: "x", price: 499 } });
    expect(exactly.deliveryFee).toBe(0);
    expect(exactly.taxes).toBe(25); // 24.95 → 25
    expect(exactly.total).toBe(524);

    const below = computeCartTotals([{ dishId: "x", qty: 1 }], { x: { id: "x", price: 498 } });
    expect(below.deliveryFee).toBe(39);
    expect(below.amountForFreeDelivery).toBe(1);
  });

  it("sums multiple lines and counts quantities, ignoring unknown dishes", () => {
    const totals = computeCartTotals(
      [
        { dishId: "a", qty: 2 },
        { dishId: "b", qty: 1 },
        { dishId: "missing", qty: 3 },
        { dishId: "c", qty: 0 },
      ],
      dishes,
    );
    expect(totals.itemCount).toBe(3);
    expect(totals.subtotal).toBe(450);
    expect(totals.deliveryFee).toBe(39);
    expect(totals.taxes).toBe(23); // 22.5 → 23
    expect(totals.total).toBe(512);
    expect(totals.lines).toHaveLength(2);
  });

  it("flags totals above ₹2,000 through the total (approval threshold)", () => {
    // 7 × Hyderabadi Chicken Biryani (Combo), R004, ₹343 = 2401; tax 120.05 → 120.
    const totals = computeCartTotals([{ dishId: "D0083", qty: 7 }], DISHES_BY_ID);
    expect(DISHES_BY_ID.D0083.price).toBe(343);
    expect(totals.subtotal).toBe(2401);
    expect(totals.deliveryFee).toBe(0);
    expect(totals.taxes).toBe(120);
    expect(totals.total).toBe(2521);
    expect(totals.total).toBeGreaterThan(APPROVAL_THRESHOLD);
  });
});

describe("cart item helpers", () => {
  it("adds new items and increments existing ones", () => {
    const once = addItemToCart([], "D1472", 1);
    expect(once).toEqual([{ dishId: "D1472", qty: 1 }]);
    const twice = addItemToCart(once, "D1472", 2);
    expect(twice).toEqual([{ dishId: "D1472", qty: 3 }]);
    // original array is not mutated
    expect(once).toEqual([{ dishId: "D1472", qty: 1 }]);
  });

  it("decrements and removes lines that reach zero", () => {
    const items = [
      { dishId: "D1472", qty: 2 },
      { dishId: "D1471", qty: 1 },
    ];
    expect(decrementItemInCart(items, "D1472")).toEqual([
      { dishId: "D1472", qty: 1 },
      { dishId: "D1471", qty: 1 },
    ]);
    expect(decrementItemInCart(items, "D1471")).toEqual([{ dishId: "D1472", qty: 2 }]);
  });

  it("replaces a dish keeping quantity and merges into an existing target", () => {
    const items = [
      { dishId: "D1472", qty: 2 },
      { dishId: "D1471", qty: 1 },
    ];
    expect(replaceDishInCart(items, "D1472", "D1453", 2)).toEqual([
      { dishId: "D1471", qty: 1 },
      { dishId: "D1453", qty: 2 },
    ]);
    expect(replaceDishInCart(items, "D1472", "D1471", 2)).toEqual([{ dishId: "D1471", qty: 3 }]);
    expect(replaceDishInCart(items, "D1472", "D1472", 2)).toBe(items);
    expect(replaceDishInCart(items, "D9999", "D1471", 2)).toBe(items);
  });

  it("builds order-independent cart signatures", () => {
    const one = cartSignature([
      { dishId: "D1472", qty: 1 },
      { dishId: "D1471", qty: 2 },
    ]);
    const two = cartSignature([
      { dishId: "D1471", qty: 2 },
      { dishId: "D1472", qty: 1 },
    ]);
    expect(one).toBe(two);
    expect(one).toBe("D1471:2|D1472:1");
    expect(cartSignature([{ dishId: "D1472", qty: 2 }])).not.toBe(one);
    expect(cartSignature([])).toBe("");
  });
});

describe("cartReducer (single-restaurant cart rules)", () => {
  const first = { dishId: "D1472", qty: 1 }; // Grill Cafe 59 (R059)
  const other = { dishId: "D0008", qty: 1 }; // Chaat Hub 1 (R001)

  it("adds a real dish and starts a cart for its dataset restaurant", () => {
    const state = cartReducer(EMPTY, { type: "add", dishId: first.dishId, qty: 1 });
    expect(state).toEqual({ restaurantId: "R059", items: [{ dishId: "D1472", qty: 1 }] });
  });

  it("ignores unknown dishes", () => {
    expect(cartReducer(EMPTY, { type: "add", dishId: "does-not-exist" })).toBe(EMPTY);
    expect(cartReducer(EMPTY, { type: "add", dishId: "D0001" }).restaurantId).toBe("R001");
    expect(cartReducer(EMPTY, { type: "add", dishId: "D9999" })).toBe(EMPTY);
  });

  it("replaces the cart when adding from another restaurant", () => {
    const state = cartReducer(
      { restaurantId: "R059", items: [{ dishId: "D1472", qty: 2 }] },
      { type: "add", dishId: other.dishId, qty: 1 },
    );
    expect(state).toEqual({ restaurantId: "R001", items: [{ dishId: "D0008", qty: 1 }] });
  });

  it("increments existing quantities and caps a line at 20", () => {
    const start = { restaurantId: "R059", items: [{ dishId: "D1472", qty: 2 }] };
    expect(cartReducer(start, { type: "increment", dishId: "D1472" }).items[0].qty).toBe(3);
    expect(cartReducer(start, { type: "increment", dishId: "D1472", by: 50 }).items[0].qty).toBe(20);
    expect(cartReducer(start, { type: "increment", dishId: "D1471" })).toBe(start);
  });

  it("decrements, removes and resets to an empty cart when the last line goes", () => {
    const start = { restaurantId: "R059", items: [{ dishId: "D1472", qty: 2 }] };
    expect(cartReducer(start, { type: "decrement", dishId: "D1472" }).items[0].qty).toBe(1);
    expect(cartReducer(start, { type: "remove", dishId: "D1472" })).toEqual(EMPTY);
    expect(cartReducer(start, { type: "clearCart" })).toEqual(EMPTY);
  });

  it("replaces the whole cart with replaceCart", () => {
    const start = { restaurantId: "R059", items: [{ dishId: "D1472", qty: 2 }] };
    const next = cartReducer(start, {
      type: "replaceCart",
      dishId: "D0083",
      qty: 2,
      restaurantId: "R004",
    });
    expect(next).toEqual({ restaurantId: "R004", items: [{ dishId: "D0083", qty: 2 }] });
    // Swapping to an unknown dish is ignored.
    expect(cartReducer(start, { type: "replaceCart", dishId: "D9999", qty: 2 })).toBe(start);
  });

  it("swaps a dish only within the same restaurant", () => {
    const start = { restaurantId: "R059", items: [{ dishId: "D1472", qty: 2 }] };
    const swapped = cartReducer(start, {
      type: "replaceDish",
      fromDishId: "D1472",
      toDishId: "D1471",
      qty: 2,
    });
    expect(swapped.restaurantId).toBe("R059");
    expect(swapped.items).toEqual([{ dishId: "D1471", qty: 2 }]);

    // Cross-restaurant swap is rejected.
    expect(
      cartReducer(start, {
        type: "replaceDish",
        fromDishId: "D1472",
        toDishId: "D0008",
        qty: 2,
      }),
    ).toBe(start);
    // Swapping a dish that isn't in the cart is a no-op.
    expect(
      cartReducer(start, {
        type: "replaceDish",
        fromDishId: "D1471",
        toDishId: "D1453",
        qty: 2,
      }),
    ).toBe(start);
  });

  it("ignores unknown action types", () => {
    expect(cartReducer(EMPTY, { type: "nonsense" })).toBe(EMPTY);
  });
});
