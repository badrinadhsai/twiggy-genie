/** Zod request schemas. Validation happens before controllers run. */
import { z } from "zod";
import { normalizeAllergenList } from "../utils/allergens.js";

const optionalNumber = (schema) =>
  z.preprocess((value) => {
    if (value === undefined || value === null || value === "") return undefined;
    return Number(value);
  }, schema.optional());

const optionalBoolean = z.preprocess((value) => {
  if (value === undefined || value === null || value === "") return undefined;
  if (value === true || value === "true" || value === "1" || value === 1) return true;
  if (value === false || value === "false" || value === "0" || value === 0) return false;
  return value;
}, z.boolean().optional());

const allergensSchema = z
  .array(z.string())
  .max(20)
  .transform((list, ctx) => {
    const { allergens, unknown } = normalizeAllergenList(list);
    if (unknown.length > 0) {
      ctx.addIssue({
        code: "custom",
        message: `Unknown allergen keys: ${unknown.join(", ")}`,
      });
      return z.NEVER;
    }
    return allergens;
  });

export const dietSchema = z.enum(["veg", "nonveg", "jain"]);

export const signupSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
    password: z.string().min(8, "Password must be at least 8 characters.").max(128),
    city: z.string().trim().min(2).max(80).optional(),
    address: z.string().trim().max(300).optional(),
    diet: dietSchema.optional(),
    allergens: allergensSchema.optional(),
    budget: z.number().int().min(100).max(5000).optional(),
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
    password: z.string().min(1).max(128),
  })
  .strict();

export const profileUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    city: z.string().trim().min(2).max(80).optional(),
    address: z.string().trim().max(300).optional(),
    diet: dietSchema.optional(),
    allergens: allergensSchema.optional(),
    budget: z.number().int().min(100).max(5000).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "Provide at least one profile field to update." });

export const restaurantQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  city: z.string().trim().max(60).optional(),
  cuisine: z.string().trim().max(60).optional(),
  vegFriendly: optionalBoolean,
  status: z.enum(["all", "open", "closed"]).optional(),
  minRating: optionalNumber(z.number().min(0).max(5)),
  priceBand: optionalNumber(z.number().int().min(1).max(3)),
  minPrice: optionalNumber(z.number().int().min(0)),
  maxPrice: optionalNumber(z.number().int().min(0)),
  sort: z.enum(["recommended", "rating", "price-low", "price-high", "name"]).optional(),
  page: optionalNumber(z.number().int().min(1)),
  limit: optionalNumber(z.number().int().min(1).max(100)),
});

export const menuQuerySchema = z.object({
  vegType: z.enum(["veg", "nonveg", "egg"]).optional(),
  jainFriendly: optionalBoolean,
  minPrice: optionalNumber(z.number().int().min(0)),
  maxPrice: optionalNumber(z.number().int().min(0)),
});

export const dishesQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  vegType: z.enum(["veg", "nonveg", "egg"]).optional(),
  vegFriendlyOnly: optionalBoolean,
  jainFriendly: optionalBoolean,
  maxPrice: optionalNumber(z.number().int().min(0)),
  minRating: optionalNumber(z.number().min(0).max(5)),
  openOnly: optionalBoolean,
  allergenFree: z.string().trim().max(40).optional(),
  sort: z.enum(["rating", "price-low", "price-high", "spice"]).optional(),
  page: optionalNumber(z.number().int().min(1)),
  limit: optionalNumber(z.number().int().min(1).max(100)),
});

export const cartAddSchema = z
  .object({
    dishId: z.string().trim().min(1).max(20),
    quantity: z.number().int().min(1).max(20).optional().default(1),
    replaceCart: z.boolean().optional().default(false),
  })
  .strict();

export const cartUpdateSchema = z
  .object({
    quantity: z.number().int().min(1).max(20),
  })
  .strict();

export const locationSchema = z
  .object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  })
  .strict();

export const previewSchema = z
  .object({
    location: locationSchema.optional(),
  })
  .strict();

export const placeOrderSchema = z
  .object({
    confirmationId: z.string().trim().min(8).max(128),
    approvedOverLimit: z.boolean().optional().default(false),
    location: locationSchema.optional(),
  })
  .strict();

export const simulateSchema = z
  .object({
    action: z.enum(["advance"]).optional().default("advance"),
  })
  .strict();

// ---- Phase 5: Genie agent ----
export const genieConversationIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{1,64}$/, "conversationId must be 1-64 letters, digits, hyphens or underscores.");

export const genieChatSchema = z
  .object({
    conversationId: genieConversationIdSchema.optional(),
    messages: z.array(z.unknown()).min(1).max(100),
  })
  .strict();

export const genieConfirmSchema = z
  .object({
    conversationId: genieConversationIdSchema,
    approvedOverLimit: z.boolean().optional().default(false),
  })
  .strict();
