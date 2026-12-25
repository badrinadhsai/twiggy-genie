import type { AddToCartInput } from "./schemas.js";
import type { ToolContext } from "./types.js";

/**
 * Tool: add_to_cart.
 * Delegates to POST /api/cart/items for the authenticated user. Pricing,
 * dietary/allergen guardrails, closed-kitchen checks and one-kitchen cart
 * rules are all enforced by the backend.
 */
export async function addToCart(args: AddToCartInput, ctx: ToolContext) {
  const result = await ctx.api.addToCart(
    ctx.token,
    {
      dishId: args.dishId,
      quantity: args.quantity,
      replaceCart: args.replaceCart,
    },
    { signal: ctx.signal },
  );
  return { cart: result.cart };
}
