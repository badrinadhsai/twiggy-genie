/**
 * Server-authoritative billing rules (whole Indian Rupees).
 *
 *   subtotal    = sum(dish.price * qty)
 *   deliveryFee = 0 when subtotal >= 499, otherwise 39 (empty cart = 0)
 *   taxes       = round(subtotal * 0.05)
 *   total       = subtotal + deliveryFee + taxes
 *   approval    = total > 2000 requires explicit renewed approval
 *
 * The frontend shows these values but the backend always recomputes them from
 * database prices; client-supplied totals are never trusted.
 */
import { DEFAULT_PRICING } from "../config/env.js";

export const PRICING = DEFAULT_PRICING;

export function computeTotals(items) {
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const deliveryFee =
    items.length === 0 || subtotal >= PRICING.freeDeliveryThreshold ? 0 : PRICING.deliveryFee;
  const taxes = Math.round(subtotal * PRICING.taxRate);
  const total = subtotal + deliveryFee + taxes;
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  return {
    subtotal,
    deliveryFee,
    taxes,
    total,
    itemCount,
    freeDeliveryThreshold: PRICING.freeDeliveryThreshold,
    amountForFreeDelivery: Math.max(0, PRICING.freeDeliveryThreshold - subtotal),
    taxRate: PRICING.taxRate,
    approvalThreshold: PRICING.approvalThreshold,
    approvalRequired: total > PRICING.approvalThreshold,
  };
}

/** Stable cart fingerprint: sorted "dishId:qty" pairs joined with "|". */
export function cartSignature(items) {
  return items
    .map((item) => `${item.dishId}:${item.quantity}`)
    .sort()
    .join("|");
}
