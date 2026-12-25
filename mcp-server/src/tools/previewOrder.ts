import type { PreviewOrderInput } from "./schemas.js";
import type { ToolContext } from "./types.js";

/**
 * Tool: preview_order.
 * Delegates to POST /api/orders/preview. Creates a single-use, expiring,
 * user-bound confirmation for the exact cart snapshot. Never places an order.
 */
export async function previewOrder(args: PreviewOrderInput, ctx: ToolContext) {
  const input = args.location ? { location: args.location } : {};
  const { preview } = await ctx.api.previewOrder(ctx.token, input, { signal: ctx.signal });

  const confirmation = `confirmationId "${preview.confirmationId}"`;
  const expiry = `expires at ${preview.expiresAt}`;
  const nextStep = preview.approvalRequired
    ? `Show this preview to the user. The total of INR ${preview.totals.total} exceeds the approval threshold of INR ${preview.approvalThreshold}: only after the user explicitly approves the over-budget total, call place_order with ${confirmation} and approvedOverLimit: true. The confirmation is single-use, ${expiry}, and bound to this exact cart.`
    : `Show this preview to the user and call place_order with ${confirmation} only after the user explicitly confirms. The confirmation is single-use, ${expiry}, and bound to this exact cart.`;

  return { preview, nextStep };
}
