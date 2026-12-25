/**
 * In-memory catalogue store shared by the catalogue UI and the legacy
 * scripted-engine tests.
 *
 * The arrays/maps are stable references that are mutated in place when the
 * backend catalogue arrives, so modules importing them (including the legacy
 * genieEngine used only by tests) always read the latest API-loaded records.
 * The store starts EMPTY: the runtime never falls back to bundled dataset files.
 */
import { normalizeCatalog } from "../utils/catalogNormalize.js";

export const RESTAURANTS = [];
export const RESTAURANTS_BY_ID = {};
export const RESTAURANTS_BY_SLUG = {};
export const RESTAURANT_CITIES = [];
export const RESTAURANT_CUISINES = [];
export const DISHES = [];
export const DISHES_BY_ID = {};
export const DISHES_BY_RESTAURANT = new Map();

let hydrated = false;

function replaceArray(target, next) {
  target.length = 0;
  target.push(...next);
}

function replaceObject(target, entries) {
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, entries);
}

/** Loads normalised restaurants/dishes from an API catalogue payload. */
export function hydrateCatalog(payload) {
  const { restaurants, dishes } = normalizeCatalog(payload);
  replaceArray(RESTAURANTS, restaurants);
  replaceArray(DISHES, dishes);
  replaceObject(RESTAURANTS_BY_ID, Object.fromEntries(restaurants.map((r) => [r.id, r])));
  replaceObject(RESTAURANTS_BY_SLUG, Object.fromEntries(restaurants.map((r) => [r.slug, r])));
  replaceObject(DISHES_BY_ID, Object.fromEntries(dishes.map((d) => [d.id, d])));
  DISHES_BY_RESTAURANT.clear();
  for (const dish of dishes) {
    if (!DISHES_BY_RESTAURANT.has(dish.restaurantId)) DISHES_BY_RESTAURANT.set(dish.restaurantId, []);
    DISHES_BY_RESTAURANT.get(dish.restaurantId).push(dish);
  }
  replaceArray(
    RESTAURANT_CITIES,
    [...new Set(restaurants.map((r) => r.city).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
  );
  replaceArray(
    RESTAURANT_CUISINES,
    [...new Set(restaurants.map((r) => r.cuisine).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
  );
  hydrated = true;
  return { restaurants, dishes };
}

export function isCatalogHydrated() {
  return hydrated;
}

export function clearCatalog() {
  replaceArray(RESTAURANTS, []);
  replaceArray(DISHES, []);
  replaceObject(RESTAURANTS_BY_ID, {});
  replaceObject(RESTAURANTS_BY_SLUG, {});
  replaceObject(DISHES_BY_ID, {});
  DISHES_BY_RESTAURANT.clear();
  replaceArray(RESTAURANT_CITIES, []);
  replaceArray(RESTAURANT_CUISINES, []);
  hydrated = false;
}

/** Accepts a slug or original restaurant ID (case-insensitive). */
export function findRestaurant(key) {
  const value = String(key ?? "").trim();
  if (!value) return null;
  return RESTAURANTS_BY_SLUG[value.toLowerCase()] ?? RESTAURANTS_BY_ID[value.toUpperCase()] ?? null;
}
