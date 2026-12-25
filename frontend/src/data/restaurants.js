/**
 * Static dataset view used by unit tests and data-integrity checks.
 *
 * Runtime pages/components read the catalogue from the backend API through
 * CatalogContext (GET /api/catalog) or dedicated restaurant endpoints. The
 * presentation normalisers live in utils/catalogNormalize.js so runtime code
 * never imports these bundled dataset files.
 */
import { RAW_DISHES, RAW_RESTAURANTS } from "./dataset";
import { formatOpenHours, normalizeRestaurant, slugify } from "../utils/catalogNormalize";

export { formatOpenHours, normalizeRestaurant, slugify };

function buildDishStats() {
  const stats = new Map();
  for (const dish of RAW_DISHES) {
    const id = dish.restaurant_id;
    if (!stats.has(id)) {
      stats.set(id, {
        dishCount: 0,
        minDishPrice: Infinity,
        maxDishPrice: -Infinity,
        vegCount: 0,
        nonVegCount: 0,
        eggCount: 0,
        jainCount: 0,
      });
    }
    const entry = stats.get(id);
    entry.dishCount += 1;
    entry.minDishPrice = Math.min(entry.minDishPrice, dish.price);
    entry.maxDishPrice = Math.max(entry.maxDishPrice, dish.price);
    if (dish.veg_type === "veg") entry.vegCount += 1;
    else if (dish.veg_type === "egg") entry.eggCount += 1;
    else entry.nonVegCount += 1;
    if (dish.jain_friendly) entry.jainCount += 1;
  }
  return stats;
}

const DISH_STATS_BY_RESTAURANT = buildDishStats();

export const RESTAURANTS = RAW_RESTAURANTS.map((raw) => {
  const stats = DISH_STATS_BY_RESTAURANT.get(raw.id) ?? {
    dishCount: 0,
    minDishPrice: 0,
    maxDishPrice: 0,
    vegCount: 0,
    nonVegCount: 0,
    eggCount: 0,
    jainCount: 0,
  };
  return normalizeRestaurant({ ...raw, ...stats });
});

export const RESTAURANTS_BY_ID = Object.fromEntries(RESTAURANTS.map((r) => [r.id, r]));
export const RESTAURANTS_BY_SLUG = Object.fromEntries(RESTAURANTS.map((r) => [r.slug, r]));

/** Accepts the generated slug or the original restaurant ID (case-insensitive). */
export function getRestaurantBySlug(slug) {
  const key = String(slug ?? "").trim();
  if (!key) return null;
  return RESTAURANTS_BY_SLUG[key.toLowerCase()] ?? RESTAURANTS_BY_ID[key.toUpperCase()] ?? null;
}

export const RESTAURANT_CITIES = [...new Set(RESTAURANTS.map((r) => r.city))].sort((a, b) =>
  a.localeCompare(b),
);

export const RESTAURANT_CUISINES = [...new Set(RESTAURANTS.map((r) => r.cuisine))].sort((a, b) =>
  a.localeCompare(b),
);
