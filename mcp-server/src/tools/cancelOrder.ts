import type { OrderIdInput } from "./schemas.js";
import type { ToolContext } from "./types.js";

/**
 * Tool: cancel_order.
 * Delegates to POST /api/orders/:id/cancel. The backend enforces ownership
 * and only allows cancellation while the order is PLACED or ACCEPTED.
 */
export async function cancelOrder(args: OrderIdInput, ctx: ToolContext) {
  const { order } = await ctx.api.cancelOrder(ctx.token, args.orderId, { signal: ctx.signal });
  return {
    order,
    notice:
      "Order cancelled. Commerce is simulated: no payment was taken, so no refund is processed.",
  };
}
