/**
 * Typed input schemas for the eight mandatory MCP tools (zod).
 *
 * Every schema is a strict object: unknown keys (for example a forged
 * `userId`) are rejected by the SDK before a handler runs. The authenticated
 * user always comes from the validated bearer token, never from tool input.
 */
import { z } from "zod";

export const locationInputSchema = z
  .object({
    lat: z.number().min(-90).max(90).describe("Latitude in decimal degrees (-90 to 90)."),
    lng: z.number().min(-180).max(180).describe("Longitude in decimal degrees (-180 to 180)."),
  })
  .strict();

export const searchRestaurantsInputSchema = z
  .object({
    q: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .optional()
      .describe("Free-text search over restaurant name, city, cuisine and dish names (never descriptions)."),
    city: z.string().trim().min(1).max(60).optional().describe("Exact city name filter, e.g. Pune."),
    cuisine: z.string().trim().min(1).max(60).optional().describe("Exact cuisine filter, e.g. North Indian."),
    vegFriendly: z
      .boolean()
      .optional()
      .describe("When true, only kitchens where at least half of the dishes are vegetarian."),
    priceBand: z
      .number()
      .int()
      .min(1)
      .max(3)
      .optional()
      .describe("Price band filter: 1 (budget), 2 (mid), 3 (premium)."),
    minRating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating (0 to 5)."),
    status: z.enum(["open", "closed"]).optional().describe("Filter by current kitchen status; omit for all."),
    sort: z
      .enum(["recommended", "rating", "price-low", "price-high", "name"])
      .optional()
      .describe("Sort order. Defaults to recommended."),
    page: z.number().int().min(1).optional().describe("1-based page number. Defaults to 1."),
    limit: z
      .number()
      .int()
      .min(1)
      .max(100)
      .optional()
      .describe("Page size (1-100). Defaults to 20."),
  })
  .strict();

export const getMenuInputSchema = z
  .object({
    restaurantId: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .describe("Original restaurant ID (for example R001 or R059) or its supported slug."),
    vegType: z.enum(["veg", "nonveg", "egg"]).optional().describe("Optional veg_type filter."),
    jainFriendly: z.boolean().optional().describe("When true, only dishes explicitly marked Jain-friendly."),
    minPrice: z.number().int().min(0).optional().describe("Minimum dish price in INR."),
    maxPrice: z.number().int().min(0).optional().describe("Maximum dish price in INR."),
  })
  .strict()
  .refine(
    (value) => value.minPrice === undefined || value.maxPrice === undefined || value.minPrice <= value.maxPrice,
    { message: "minPrice cannot be greater than maxPrice." },
  );

export const addToCartInputSchema = z
  .object({
    dishId: z
      .string()
      .trim()
      .min(1)
      .max(20)
      .describe("Original dish ID from the dataset, for example D1472 (returned by get_menu)."),
    quantity: z
      .number()
      .int()
      .min(1)
      .max(20)
      .default(1)
      .describe("Quantity to add (1-20). Adding an existing dish increases its quantity up to 20."),
    replaceCart: z
      .boolean()
      .default(false)
      .describe(
        "Only when the dish belongs to another kitchen than the current cart: set true to explicitly replace the cart. Defaults to false (conflict is returned).",
      ),
  })
  .strict();

export const viewCartInputSchema = z.strictObject({});

export const previewOrderInputSchema = z
  .object({
    location: locationInputSchema
      .optional()
      .describe("Optional shared customer location used only for the travel ETA. Omit if unknown."),
  })
  .strict();

export const placeOrderInputSchema = z
  .object({
    confirmationId: z
      .string()
      .trim()
      .min(8)
      .max(128)
      .describe("The single-use confirmationId returned by preview_order for the exact cart snapshot."),
    approvedOverLimit: z
      .boolean()
      .default(false)
      .describe(
        "Must be true only after the user explicitly approves a preview whose total exceeds the approval threshold (INR 2000).",
      ),
    location: locationInputSchema
      .optional()
      .describe("Optional shared customer location used for the ETA snapshot (should match the preview location)."),
  })
  .strict();

export const orderIdInputSchema = z
  .object({
    orderId: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .describe("Order ID returned by place_order (for example TG-XXXX-XXXXXX)."),
  })
  .strict();

export type SearchRestaurantsInput = z.infer<typeof searchRestaurantsInputSchema>;
export type GetMenuInput = z.infer<typeof getMenuInputSchema>;
export type AddToCartInput = z.infer<typeof addToCartInputSchema>;
export type ViewCartInput = z.infer<typeof viewCartInputSchema>;
export type PreviewOrderInput = z.infer<typeof previewOrderInputSchema>;
export type PlaceOrderInput = z.infer<typeof placeOrderInputSchema>;
export type OrderIdInput = z.infer<typeof orderIdInputSchema>;
