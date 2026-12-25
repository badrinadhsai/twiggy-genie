/**
 * Competition dataset access layer (Phase 2).
 *
 * The JSON files in /data are the source of truth and are imported directly so
 * the app always reflects the original records. Nothing in this file rewrites
 * or fabricates dataset values — normalised views are built in restaurants.js
 * and dishes.js by spreading each raw record and adding documented aliases
 * plus clearly-derived, presentation-only fields.
 *
 * Source files verified at integration time (see data/README.md):
 *   - data/restaurants.json (120 records)
 *   - data/dishes.json      (3,000 records)
 *   - data/intents.json     (40 records)
 *   - data/restaurants.csv  and data/dishes.csv are checked as mirrors in tests.
 */
import restaurantsRaw from "../../../data/restaurants.json";
import dishesRaw from "../../../data/dishes.json";
import intentsRaw from "../../../data/intents.json";

export const RAW_RESTAURANTS = restaurantsRaw;
export const RAW_DISHES = dishesRaw;
export const RAW_INTENTS = intentsRaw;

export const DATASET_FILES = Object.freeze({
  restaurants: "/data/restaurants.json",
  dishes: "/data/dishes.json",
  intents: "/data/intents.json",
  restaurantsCsv: "/data/restaurants.csv",
  dishesCsv: "/data/dishes.csv",
});

/** Counts computed from the imported files — never hard-coded assumptions. */
export const DATASET_COUNTS = Object.freeze({
  restaurants: RAW_RESTAURANTS.length,
  dishes: RAW_DISHES.length,
  intents: RAW_INTENTS.length,
});

/** Allergen keys actually present in dishes.json. */
export const DATASET_ALLERGEN_KEYS = Object.freeze([
  "gluten",
  "tree_nut",
  "peanut",
  "soy",
  "dairy",
  "egg",
  "shellfish",
]);

/** Veg types actually present in dishes.json. */
export const DATASET_VEG_TYPES = Object.freeze(["veg", "nonveg", "egg"]);
