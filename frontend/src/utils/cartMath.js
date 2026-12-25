export const DELIVERY_FEE = 39;
export const FREE_DELIVERY_THRESHOLD = 499;
export const TAX_RATE = 0.05;
export const APPROVAL_THRESHOLD = 2000;

/**
 * Pure cart maths. All money values are whole rupees.
 * Taxes are a flat 5% (simulated-pricing assumption) rounded to the nearest rupee.
 */
export function computeCartTotals(items = [], dishesById = {}) {
  const lines = [];
  let itemCount = 0;
  let subtotal = 0;

  for (const item of items) {
    const dish = dishesById[item.dishId];
    if (!dish || !item.qty) continue;
    const lineTotal = dish.price * item.qty;
    itemCount += item.qty;
    subtotal += lineTotal;
    lines.push({ dishId: item.dishId, qty: item.qty, dish, lineTotal });
  }

  const deliveryFee = subtotal === 0 || subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE;
  const taxes = Math.round(subtotal * TAX_RATE);
  const total = subtotal + deliveryFee + taxes;
  const amountForFreeDelivery = Math.max(0, FREE_DELIVERY_THRESHOLD - subtotal);

  return {
    lines,
    itemCount,
    subtotal,
    deliveryFee,
    taxes,
    total,
    amountForFreeDelivery,
  };
}

/** Stable signature for a cart's contents — used to bind a preview to exact items. */
export function cartSignature(items = []) {
  return [...items]
    .map((item) => `${item.dishId}:${item.qty}`)
    .sort()
    .join("|");
}

/** Applies an add operation to a plain items array (helper for tests and the reducer). */
export function addItemToCart(items, dishId, qty = 1) {
  const existing = items.find((item) => item.dishId === dishId);
  if (existing) {
    return items.map((item) =>
      item.dishId === dishId ? { ...item, qty: item.qty + qty } : item,
    );
  }
  return [...items, { dishId, qty }];
}

export function decrementItemInCart(items, dishId) {
  return items
    .map((item) => (item.dishId === dishId ? { ...item, qty: item.qty - 1 } : item))
    .filter((item) => item.qty > 0);
}

/**
 * Replaces one dish with another, keeping the original quantity.
 * If the target dish is already in the cart, quantities are merged.
 */
export function replaceDishInCart(items, fromDishId, toDishId, qty) {
  const source = items.find((item) => item.dishId === fromDishId);
  if (!source || fromDishId === toDishId) return items;
  const movedQty = Number.isFinite(qty) && qty > 0 ? qty : source.qty;
  const withoutSource = items.filter((item) => item.dishId !== fromDishId);
  const existingTarget = withoutSource.find((item) => item.dishId === toDishId);
  if (existingTarget) {
    return withoutSource.map((item) =>
      item.dishId === toDishId ? { ...item, qty: item.qty + movedQty } : item,
    );
  }
  return [...withoutSource, { dishId: toDishId, qty: movedQty }];
}
