/**
 * Deterministic order-status simulator for simulated order tracking.
 * Pure functions: they never touch the network and never place real orders.
 *
 * Lifecycle: PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED
 * A simulated order can be cancelled only while PLACED or ACCEPTED.
 */
import { ORDER_STAGES } from "../utils/constants";
import { TRACKING_STATES } from "../data/orders";

const STAGE_KEYS = ORDER_STAGES.map((stage) => stage.key);

export function nextStage(status) {
  const index = STAGE_KEYS.indexOf(status);
  if (index === -1 || index === STAGE_KEYS.length - 1) return null;
  return STAGE_KEYS[index + 1];
}

export function canCancelOrder(status) {
  return TRACKING_STATES.CANCELLABLE.includes(status);
}

export function advanceOrder(order, nowLabel) {
  const next = nextStage(order.status);
  if (!next) return order;
  const updated = {
    ...order,
    status: next,
    timeline: { ...order.timeline, [next]: nowLabel },
  };
  if (next === "DELIVERED") {
    updated.deliveredAt = nowLabel;
    updated.eta = nowLabel;
  }
  if (next === "OUT_FOR_DELIVERY" && /assigning/i.test(order.rider ?? "")) {
    updated.rider = "Demo delivery partner";
  }
  return updated;
}

export function cancelOrder(order, nowLabel) {
  if (!canCancelOrder(order.status)) return order;
  return {
    ...order,
    status: "CANCELLED",
    cancelledAt: nowLabel,
    timeline: { ...order.timeline, CANCELLED: nowLabel },
  };
}

/** Returns a fresh, independent copy so simulations can be reset. */
export function cloneOrders(orders) {
  return orders.map((order) => ({
    ...order,
    items: order.items.map((item) => ({ ...item })),
    timeline: { ...order.timeline },
  }));
}

export function cloneOrder(order) {
  return {
    ...order,
    items: order.items.map((item) => ({ ...item })),
    timeline: { ...order.timeline },
  };
}
