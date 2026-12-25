import type { PlaceOrderInput } from "./schemas.js";
import type { ToolContext } from "./types.js";

/**
 * Tool: place_order.
 * Delegates to POST /api/orders with the caller-supplied confirmation ID.
 * The backend enforces confirmation ownership, expiry, single use, unchanged
 * cart snapshot, kitchen availability, diet/allergen guardrails, budget
 * approval and transactional placement. This server never auto-approves an
 * over-budget order and never invents a confirmation ID.
 */
export async function placeOrder(args: PlaceOrderInput, ctx: ToolContext) {
  const input = {
    confirmationId: args.confirmationId,
    approvedOverLimit: args.approvedOverLimit === true,
    ...(args.location ? { location: args.location } : {}),
  };
  const { order } = await ctx.api.placeOrder(ctx.token, input, { signal: ctx.signal });
  return {
    order,
    notice:
      "Order placed in simulated commerce mode. No payment was taken and no real kitchen or delivery partner was contacted. Use track_order with this order ID to follow the simulated status.",
  };
}
