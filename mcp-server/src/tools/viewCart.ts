import type { ToolContext } from "./types.js";

/**
 * Tool: view_cart.
 * Delegates to GET /api/cart for the authenticated user only.
 */
export async function viewCart(ctx: ToolContext) {
  const result = await ctx.api.getCart(ctx.token, { signal: ctx.signal });
  return { cart: result.cart };
}
