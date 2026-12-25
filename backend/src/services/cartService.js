/** M2: persistent, server-authoritative cart per authenticated user. */
import { badRequest, conflict, notFound, unprocessable } from "../utils/errors.js";
import { assertDishAllowedForProfile } from "../utils/guardrails.js";
import { computeTotals, cartSignature } from "../utils/pricing.js";
import { toCartItem, toDish } from "../utils/serializers.js";

const MAX_QUANTITY = 20;

async function getProfileRow(db, userId) {
  const result = await db.query(
    "SELECT user_id, name, city, address, diet, allergens, budget FROM user_profiles WHERE user_id = $1",
    [userId],
  );
  if (result.rows.length === 0) throw notFound("PROFILE_NOT_FOUND", "Profile not found.");
  return result.rows[0];
}

export async function ensureCartRow(db, userId) {
  await db.query("INSERT INTO carts (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING", [userId]);
  const result = await db.query("SELECT * FROM carts WHERE user_id = $1", [userId]);
  return result.rows[0];
}

/** Loads the cart with dish rows, restaurant and server-computed totals. */
export async function loadCart(db, userId) {
  const cartRow = await ensureCartRow(db, userId);
  const itemRows = await db.query(
    `SELECT ci.id, ci.cart_id, ci.dish_id, ci.quantity,
            d.restaurant_id, d.name, d.veg_type, d.jain_friendly, d.spice_level,
            d.allergens, d.price, d.prep_minutes, d.rating
     FROM cart_items ci
     JOIN dishes d ON d.id = ci.dish_id
     WHERE ci.cart_id = $1
     ORDER BY ci.id ASC`,
    [cartRow.id],
  );

  let restaurantRow = null;
  if (cartRow.restaurant_id) {
    const r = await db.query("SELECT * FROM restaurants WHERE id = $1", [cartRow.restaurant_id]);
    restaurantRow = r.rows[0] ?? null;
  }

  const items = itemRows.rows.map((row) => {
    const dish = toDish({
      id: row.dish_id,
      restaurant_id: row.restaurant_id,
      name: row.name,
      veg_type: row.veg_type,
      jain_friendly: row.jain_friendly,
      spice_level: row.spice_level,
      allergens: row.allergens,
      price: row.price,
      prep_minutes: row.prep_minutes,
      rating: row.rating,
    });
    return toCartItem({ ...row, dish });
  });

  const pricingItems = items.map((item) => ({
    dishId: item.dishId,
    unitPrice: item.dish.price,
    quantity: item.qty,
  }));
  const totals = computeTotals(pricingItems);
  const restaurantId = items.length > 0 ? cartRow.restaurant_id : null;

  return {
    cartRow,
    restaurantRow,
    restaurantId,
    restaurant: restaurantRow
      ? {
          id: restaurantRow.id,
          slug: restaurantRow.slug,
          name: restaurantRow.name,
          city: restaurantRow.city,
          cuisine: restaurantRow.cuisine,
          isOpen: restaurantRow.is_open,
          is_open: restaurantRow.is_open,
          hours: restaurantRow.open_hours,
          open_hours: restaurantRow.open_hours,
        }
      : null,
    items,
    totals,
    signature: cartSignature(pricingItems),
  };
}

export function serializeCart(loaded) {
  return {
    id: Number(loaded.cartRow.id),
    restaurantId: loaded.restaurantId,
    restaurant: loaded.restaurant,
    items: loaded.items,
    totals: loaded.totals,
    cartSignature: loaded.signature,
  };
}

export async function getCart(db, userId) {
  return serializeCart(await loadCart(db, userId));
}

export async function addItem(db, userId, { dishId, quantity = 1, replaceCart = false }) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
    throw badRequest("VALIDATION_ERROR", `Quantity must be between 1 and ${MAX_QUANTITY}.`);
  }
  const dishResult = await db.query("SELECT * FROM dishes WHERE id = $1", [String(dishId)]);
  if (dishResult.rows.length === 0) throw notFound("DISH_NOT_FOUND", "Dish not found.");
  const dish = toDish(dishResult.rows[0]);
  const profile = await getProfileRow(db, userId);
  assertDishAllowedForProfile(dish, profile);

  const restaurantResult = await db.query("SELECT * FROM restaurants WHERE id = $1", [dish.restaurantId]);
  const restaurant = restaurantResult.rows[0];
  if (!restaurant) throw notFound("RESTAURANT_NOT_FOUND", "Restaurant not found.");
  if (!restaurant.is_open) {
    throw conflict(
      "RESTAURANT_CLOSED",
      `${restaurant.name} is closed right now and cannot accept orders.`,
      { restaurantId: restaurant.id },
    );
  }

  return db.transaction(async (tx) => {
    const cart = await ensureCartRow(tx, userId);
    const locked = await tx.query("SELECT * FROM carts WHERE id = $1 FOR UPDATE", [cart.id]);
    const cartRow = locked.rows[0];

    if (cartRow.restaurant_id && cartRow.restaurant_id !== dish.restaurantId) {
      if (!replaceCart) {
        const current = await tx.query("SELECT name FROM restaurants WHERE id = $1", [
          cartRow.restaurant_id,
        ]);
        throw conflict(
          "CART_RESTAURANT_CONFLICT",
          "Your cart contains items from another kitchen. One kitchen per order.",
          {
            currentRestaurantId: cartRow.restaurant_id,
            currentRestaurantName: current.rows[0]?.name ?? null,
            requestedRestaurantId: dish.restaurantId,
          },
        );
      }
      await tx.query("DELETE FROM cart_items WHERE cart_id = $1", [cartRow.id]);
      await tx.query("UPDATE carts SET restaurant_id = $2, updated_at = NOW() WHERE id = $1", [
        cartRow.id,
        dish.restaurantId,
      ]);
    } else if (!cartRow.restaurant_id) {
      await tx.query("UPDATE carts SET restaurant_id = $2, updated_at = NOW() WHERE id = $1", [
        cartRow.id,
        dish.restaurantId,
      ]);
    }

    const existing = await tx.query(
      "SELECT id, quantity FROM cart_items WHERE cart_id = $1 AND dish_id = $2",
      [cartRow.id, dish.id],
    );
    if (existing.rows.length > 0) {
      const nextQuantity = Number(existing.rows[0].quantity) + quantity;
      if (nextQuantity > MAX_QUANTITY) {
        throw unprocessable(
          "QUANTITY_LIMIT",
          `A dish can have at most ${MAX_QUANTITY} units in one cart.`,
        );
      }
      await tx.query(
        "UPDATE cart_items SET quantity = $2, updated_at = NOW() WHERE id = $1",
        [existing.rows[0].id, nextQuantity],
      );
    } else {
      await tx.query(
        "INSERT INTO cart_items (cart_id, dish_id, quantity) VALUES ($1, $2, $3)",
        [cartRow.id, dish.id, quantity],
      );
    }
    await tx.query("UPDATE carts SET updated_at = NOW() WHERE id = $1", [cartRow.id]);
    return serializeCart(await loadCart(tx, userId));
  });
}

async function findOwnedCartItem(db, userId, itemId) {
  const id = Number(itemId);
  if (!Number.isInteger(id) || id <= 0) {
    throw notFound("CART_ITEM_NOT_FOUND", "Cart item not found.");
  }
  const result = await db.query(
    `SELECT ci.id, ci.cart_id, ci.dish_id, ci.quantity
     FROM cart_items ci JOIN carts c ON c.id = ci.cart_id
     WHERE ci.id = $1 AND c.user_id = $2`,
    [id, userId],
  );
  if (result.rows.length === 0) throw notFound("CART_ITEM_NOT_FOUND", "Cart item not found.");
  return result.rows[0];
}

export async function updateItem(db, userId, itemId, quantity) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
    throw badRequest("VALIDATION_ERROR", `Quantity must be between 1 and ${MAX_QUANTITY}.`);
  }
  const item = await findOwnedCartItem(db, userId, itemId);

  // Re-validate every cart change against the current profile and kitchen
  // status, not only when an item is first added.
  const dishResult = await db.query("SELECT * FROM dishes WHERE id = $1", [item.dish_id]);
  if (dishResult.rows.length === 0) throw notFound("DISH_NOT_FOUND", "Dish not found.");
  const dish = toDish(dishResult.rows[0]);
  const profile = await getProfileRow(db, userId);
  assertDishAllowedForProfile(dish, profile);
  const restaurantResult = await db.query("SELECT * FROM restaurants WHERE id = $1", [
    dish.restaurantId,
  ]);
  const restaurant = restaurantResult.rows[0];
  if (!restaurant) throw notFound("RESTAURANT_NOT_FOUND", "Restaurant not found.");
  if (!restaurant.is_open) {
    throw conflict(
      "RESTAURANT_CLOSED",
      `${restaurant.name} is closed right now and cannot accept orders.`,
      { restaurantId: restaurant.id },
    );
  }

  await db.query(
    "UPDATE cart_items SET quantity = $2, updated_at = NOW() WHERE id = $1",
    [item.id, quantity],
  );
  await db.query("UPDATE carts SET updated_at = NOW() WHERE id = $1", [item.cart_id]);
  return getCart(db, userId);
}

export async function removeItem(db, userId, itemId) {
  const item = await findOwnedCartItem(db, userId, itemId);
  await db.transaction(async (tx) => {
    await tx.query("DELETE FROM cart_items WHERE id = $1", [item.id]);
    const remaining = await tx.query(
      "SELECT COUNT(*)::int AS count FROM cart_items WHERE cart_id = $1",
      [item.cart_id],
    );
    if (remaining.rows[0].count === 0) {
      await tx.query("UPDATE carts SET restaurant_id = NULL, updated_at = NOW() WHERE id = $1", [
        item.cart_id,
      ]);
    } else {
      await tx.query("UPDATE carts SET updated_at = NOW() WHERE id = $1", [item.cart_id]);
    }
  });
  return getCart(db, userId);
}

export async function clearCart(db, userId) {
  const cart = await ensureCartRow(db, userId);
  await db.transaction(async (tx) => {
    await tx.query("DELETE FROM cart_items WHERE cart_id = $1", [cart.id]);
    await tx.query("UPDATE carts SET restaurant_id = NULL, updated_at = NOW() WHERE id = $1", [
      cart.id,
    ]);
  });
  return getCart(db, userId);
}

/**
 * Re-validates the cart for preview/placement using the current profile and
 * database prices. Throws 422/409 on empty cart, closed kitchen, diet or
 * allergen conflicts.
 */
export async function loadValidatedCart(db, userId) {
  const loaded = await loadCart(db, userId);
  if (loaded.items.length === 0 || !loaded.restaurantId) {
    throw unprocessable("CART_EMPTY", "Your cart is empty.");
  }
  if (!loaded.restaurantRow) {
    throw notFound("RESTAURANT_NOT_FOUND", "Restaurant not found.");
  }
  if (!loaded.restaurantRow.is_open) {
    throw conflict(
      "RESTAURANT_CLOSED",
      `${loaded.restaurantRow.name} is closed right now and cannot accept orders.`,
      { restaurantId: loaded.restaurantRow.id },
    );
  }
  const profileRow = await getProfileRow(db, userId);
  const profile = {
    diet: profileRow.diet,
    allergens: Array.isArray(profileRow.allergens) ? profileRow.allergens : [],
  };
  for (const item of loaded.items) {
    assertDishAllowedForProfile(item.dish, profile);
  }
  return loaded;
}
