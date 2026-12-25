/**
 * M2: order preview, confirmation-bound placement, tracking and the
 * controlled demo status simulator. All state is persisted in PostgreSQL.
 * Nothing here connects to a real delivery partner or payment provider.
 */
import { randomBytes } from "node:crypto";
import { conflict, notFound, unprocessable } from "../utils/errors.js";
import { cartSignature, computeTotals, PRICING } from "../utils/pricing.js";
import { estimateEta } from "../utils/eta.js";
import { loadValidatedCart } from "./cartService.js";
import { toOrder, toOrderItem } from "../utils/serializers.js";

const CANCELLABLE = new Set(["PLACED", "ACCEPTED"]);
const NEXT_STATUS = Object.freeze({
  PLACED: "ACCEPTED",
  ACCEPTED: "PREPARING",
  PREPARING: "OUT_FOR_DELIVERY",
  OUT_FOR_DELIVERY: "DELIVERED",
});

const STATUS_NOTES = Object.freeze({
  PLACED: "Order placed (simulated). No real kitchen or payment provider was contacted.",
  ACCEPTED: "Simulated: the kitchen accepted the order.",
  PREPARING: "Simulated: the kitchen is preparing the order.",
  OUT_FOR_DELIVERY: "Simulated: a demo rider picked up the order.",
  DELIVERED: "Simulated: the order was delivered.",
  CANCELLED: "Cancelled by the customer.",
});

function snapshotItems(items) {
  return items.map((item) => ({
    dishId: item.dishId,
    name: item.dish.name,
    unitPrice: item.dish.price,
    quantity: item.qty,
    lineTotal: item.dish.price * item.qty,
    vegType: item.dish.vegType,
    jainFriendly: item.dish.jainFriendly,
    allergens: item.dish.allergens,
  }));
}

function computeOrderEta(loaded, location, config) {
  const prepMinutes = Math.max(0, ...loaded.items.map((item) => Number(item.dish.prep_minutes) || 0));
  return estimateEta({
    restaurant: loaded.restaurantRow,
    userLocation: location ?? null,
    speedKmh: config.travelSpeedKmh,
    prepMinutes,
  });
}

function previewRestaurant(loaded, eta) {
  const row = loaded.restaurantRow;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    rating: Number(row.rating),
    hours: row.open_hours,
    isOpen: row.is_open,
    lat: Number(row.lat),
    lng: Number(row.lng),
  };
}

/** POST /api/orders/preview — no state changes except a short-lived confirmation. */
export async function previewOrder(db, userId, { location } = {}, config) {
  const loaded = await loadValidatedCart(db, userId);
  const items = snapshotItems(loaded.items);
  const pricingItems = items.map((item) => ({
    dishId: item.dishId,
    unitPrice: item.unitPrice,
    quantity: item.quantity,
  }));
  const totals = computeTotals(pricingItems);
  const eta = computeOrderEta(loaded, location, config);
  const confirmationId = `conf_${randomBytes(24).toString("hex")}`;
  const expiresAt = new Date(Date.now() + config.confirmationTtlSeconds * 1000);

  await db.query(
    `INSERT INTO order_confirmations
       (confirmation_id, user_id, restaurant_id, cart_signature, items,
        subtotal, delivery_fee, taxes, total, approval_required, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      confirmationId,
      userId,
      loaded.restaurantId,
      loaded.signature,
      JSON.stringify(items),
      totals.subtotal,
      totals.deliveryFee,
      totals.taxes,
      totals.total,
      totals.approvalRequired,
      expiresAt.toISOString(),
    ],
  );

  return {
    preview: {
      confirmationId,
      expiresAt: expiresAt.toISOString(),
      restaurant: previewRestaurant(loaded, eta),
      items,
      totals,
      approvalRequired: totals.approvalRequired,
      approvalThreshold: PRICING.approvalThreshold,
      eta,
      cartSignature: loaded.signature,
      simulated: true,
      note: "Simulated ordering: placing this order creates a local demo order only. No payment is taken and no real delivery partner is contacted.",
    },
  };
}

async function fetchOrderRow(db, userId, orderId) {
  const result = await db.query(
    `SELECT o.*, r.name AS restaurant_name, r.city AS restaurant_city,
            r.cuisine AS restaurant_cuisine, r.slug AS restaurant_slug
     FROM orders o JOIN restaurants r ON r.id = o.restaurant_id
     WHERE o.id = $1 AND o.user_id = $2`,
    [String(orderId), userId],
  );
  return result.rows[0] ?? null;
}

async function hydrateOrders(db, rows) {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const placeholders = ids.map((_, index) => `$${index + 1}`).join(",");
  const items = await db.query(
    `SELECT * FROM order_items WHERE order_id IN (${placeholders}) ORDER BY id ASC`,
    ids,
  );
  const history = await db.query(
    `SELECT * FROM order_status_history WHERE order_id IN (${placeholders}) ORDER BY created_at ASC, id ASC`,
    ids,
  );
  const itemsByOrder = new Map();
  for (const item of items.rows) {
    if (!itemsByOrder.has(item.order_id)) itemsByOrder.set(item.order_id, []);
    itemsByOrder.get(item.order_id).push(item);
  }
  const historyByOrder = new Map();
  for (const entry of history.rows) {
    if (!historyByOrder.has(entry.order_id)) historyByOrder.set(entry.order_id, []);
    historyByOrder.get(entry.order_id).push(entry);
  }
  return rows.map((row) =>
    toOrder(row, itemsByOrder.get(row.id) ?? [], historyByOrder.get(row.id) ?? []),
  );
}

export async function getOrder(db, userId, orderId) {
  const row = await fetchOrderRow(db, userId, orderId);
  if (!row) throw notFound("ORDER_NOT_FOUND", "Order not found.");
  const [order] = await hydrateOrders(db, [row]);
  return order;
}

export async function listOrders(db, userId) {
  const result = await db.query(
    `SELECT o.*, r.name AS restaurant_name, r.city AS restaurant_city,
            r.cuisine AS restaurant_cuisine, r.slug AS restaurant_slug
     FROM orders o JOIN restaurants r ON r.id = o.restaurant_id
     WHERE o.user_id = $1
     ORDER BY o.created_at DESC, o.id DESC`,
    [userId],
  );
  return hydrateOrders(db, result.rows);
}

function generateOrderId() {
  return `TG-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString("hex").toUpperCase()}`;
}

/**
 * POST /api/orders — places an order only with a valid, unexpired, unused
 * confirmation ID bound to this user and the exact current cart snapshot.
 */
export async function placeOrder(db, userId, input, config) {
  const confirmationId = String(input.confirmationId ?? "");
  const preCheck = await db.query(
    `SELECT confirmation_id, consumed_at, expires_at, expires_at <= NOW() AS expired
     FROM order_confirmations WHERE confirmation_id = $1 AND user_id = $2`,
    [confirmationId, userId],
  );
  if (preCheck.rows.length === 0) {
    throw conflict(
      "INVALID_CONFIRMATION",
      "A valid order preview confirmation ID is required to place an order.",
    );
  }
  const pre = preCheck.rows[0];
  if (pre.consumed_at) {
    throw conflict("CONFIRMATION_USED", "This confirmation ID was already used.");
  }
  if (pre.expired) {
    throw conflict("CONFIRMATION_EXPIRED", "This confirmation ID has expired. Preview the order again.");
  }

  return db.transaction(async (tx) => {
    // Lock the confirmation so two concurrent requests cannot both consume it.
    const locked = await tx.query(
      `SELECT *, (expires_at <= NOW()) AS expired
       FROM order_confirmations
       WHERE confirmation_id = $1 AND user_id = $2
       FOR UPDATE`,
      [confirmationId, userId],
    );
    if (locked.rows.length === 0) {
      throw conflict("INVALID_CONFIRMATION", "A valid order preview confirmation ID is required.");
    }
    const confirmation = locked.rows[0];
    if (confirmation.consumed_at) {
      throw conflict("CONFIRMATION_USED", "This confirmation ID was already used.");
    }
    if (confirmation.expired) {
      throw conflict("CONFIRMATION_EXPIRED", "This confirmation ID has expired. Preview the order again.");
    }

    // Revalidate the cart from the database; never trust frontend prices.
    const loaded = await loadValidatedCart(tx, userId);
    const items = snapshotItems(loaded.items);
    const pricingItems = items.map((item) => ({
      dishId: item.dishId,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
    }));
    const totals = computeTotals(pricingItems);
    const currentSignature = cartSignature(pricingItems);

    if (confirmation.cart_signature !== currentSignature) {
      throw conflict(
        "CONFIRMATION_CART_CHANGED",
        "Your cart changed after this preview. Preview the order again before placing it.",
      );
    }
    if (Number(confirmation.total) !== totals.total) {
      throw conflict(
        "CONFIRMATION_CART_CHANGED",
        "Prices changed after this preview. Preview the order again before placing it.",
      );
    }
    if (totals.total > PRICING.approvalThreshold && input.approvedOverLimit !== true) {
      throw unprocessable(
        "APPROVAL_REQUIRED",
        `Orders above ₹${PRICING.approvalThreshold} need explicit approval. Set approvedOverLimit to true to continue.`,
        { total: totals.total, approvalThreshold: PRICING.approvalThreshold },
      );
    }

    const eta = computeOrderEta(loaded, input.location, config);
    const consumed = await tx.query(
      `UPDATE order_confirmations SET consumed_at = NOW()
       WHERE confirmation_id = $1 AND consumed_at IS NULL
       RETURNING confirmation_id`,
      [confirmationId],
    );
    if (consumed.rows.length === 0) {
      throw conflict("CONFIRMATION_USED", "This confirmation ID was already used.");
    }

    const orderId = generateOrderId();
    const profile = await tx.query(
      "SELECT address, city FROM user_profiles WHERE user_id = $1",
      [userId],
    );
    const profileRow = profile.rows[0] ?? { address: "", city: "" };
    const deliveryAddress = [profileRow.address, profileRow.city].filter(Boolean).join(", ");

    await tx.query(
      `INSERT INTO orders
         (id, user_id, restaurant_id, status, subtotal, delivery_fee, taxes, total,
          eta_minutes, travel_minutes, distance_km, delivery_address, confirmation_id, simulated, placed_at)
       VALUES ($1,$2,$3,'PLACED',$4,$5,$6,$7,$8,$9,$10,$11,$12,TRUE,NOW())`,
      [
        orderId,
        userId,
        loaded.restaurantId,
        totals.subtotal,
        totals.deliveryFee,
        totals.taxes,
        totals.total,
        eta.totalMinutes,
        eta.travelMinutes,
        eta.distanceKm,
        deliveryAddress,
        confirmationId,
      ],
    );
    for (const item of items) {
      await tx.query(
        `INSERT INTO order_items
           (order_id, dish_id, dish_name, unit_price, quantity, line_total, veg_type, jain_friendly, allergens)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          orderId,
          item.dishId,
          item.name,
          item.unitPrice,
          item.quantity,
          item.lineTotal,
          item.vegType,
          item.jainFriendly,
          item.allergens,
        ],
      );
    }
    await tx.query(
      `INSERT INTO order_status_history (order_id, status, note, actor)
       VALUES ($1, 'PLACED', $2, 'system')`,
      [orderId, STATUS_NOTES.PLACED],
    );

    // Clear the cart only after the order was created successfully.
    await tx.query("DELETE FROM cart_items WHERE cart_id = $1", [loaded.cartRow.id]);
    await tx.query("UPDATE carts SET restaurant_id = NULL, updated_at = NOW() WHERE id = $1", [
      loaded.cartRow.id,
    ]);

    const created = await tx.query(
      `SELECT o.*, r.name AS restaurant_name, r.city AS restaurant_city,
              r.cuisine AS restaurant_cuisine, r.slug AS restaurant_slug
       FROM orders o JOIN restaurants r ON r.id = o.restaurant_id
       WHERE o.id = $1`,
      [orderId],
    );
    const [order] = await hydrateOrders(tx, created.rows);
    return order;
  });
}

export async function cancelOrder(db, userId, orderId) {
  return db.transaction(async (tx) => {
    const result = await tx.query(
      "SELECT * FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [String(orderId), userId],
    );
    if (result.rows.length === 0) throw notFound("ORDER_NOT_FOUND", "Order not found.");
    const order = result.rows[0];
    if (!CANCELLABLE.has(order.status)) {
      throw conflict(
        "INVALID_STATE",
        `Orders cannot be cancelled from status ${order.status}. Cancellation is only allowed while Placed or Accepted.`,
        { status: order.status },
      );
    }
    await tx.query(
      "UPDATE orders SET status = 'CANCELLED', cancelled_at = NOW(), updated_at = NOW() WHERE id = $1",
      [order.id],
    );
    await tx.query(
      "INSERT INTO order_status_history (order_id, status, note, actor) VALUES ($1, 'CANCELLED', $2, 'customer')",
      [order.id, STATUS_NOTES.CANCELLED],
    );
    const updated = await tx.query(
      `SELECT o.*, r.name AS restaurant_name, r.city AS restaurant_city,
              r.cuisine AS restaurant_cuisine, r.slug AS restaurant_slug
       FROM orders o JOIN restaurants r ON r.id = o.restaurant_id
       WHERE o.id = $1`,
      [order.id],
    );
    const [cancelled] = await hydrateOrders(tx, updated.rows);
    return cancelled;
  });
}

/**
 * Controlled status simulator for the demo tracking page. It only advances
 * through the fixed lifecycle and records every transition.
 */
export async function simulateOrder(db, userId, orderId) {
  return db.transaction(async (tx) => {
    const result = await tx.query(
      "SELECT * FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [String(orderId), userId],
    );
    if (result.rows.length === 0) throw notFound("ORDER_NOT_FOUND", "Order not found.");
    const order = result.rows[0];
    if (order.status === "CANCELLED") {
      throw conflict("INVALID_STATE", "Cancelled orders cannot change status.", { status: order.status });
    }
    if (order.status === "DELIVERED") {
      throw conflict("INVALID_STATE", "Delivered orders cannot change status.", { status: order.status });
    }
    const next = NEXT_STATUS[order.status];
    if (!next) {
      throw conflict("INVALID_STATE", `No next status from ${order.status}.`, { status: order.status });
    }
    await tx.query(
      `UPDATE orders SET status = $2, updated_at = NOW(),
         delivered_at = CASE WHEN $2 = 'DELIVERED' THEN NOW() ELSE delivered_at END
       WHERE id = $1`,
      [order.id, next],
    );
    await tx.query(
      "INSERT INTO order_status_history (order_id, status, note, actor) VALUES ($1, $2, $3, 'simulator')",
      [order.id, next, STATUS_NOTES[next]],
    );
    const updated = await tx.query(
      `SELECT o.*, r.name AS restaurant_name, r.city AS restaurant_city,
              r.cuisine AS restaurant_cuisine, r.slug AS restaurant_slug
       FROM orders o JOIN restaurants r ON r.id = o.restaurant_id
       WHERE o.id = $1`,
      [order.id],
    );
    const [simulated] = await hydrateOrders(tx, updated.rows);
    return simulated;
  });
}

export const ORDER_STATUSES = Object.freeze([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);
export { toOrderItem };
