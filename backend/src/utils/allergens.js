/**
 * Canonical allergen keys from the competition dataset plus safe aliases.
 * Matching is normalized: lowercase, trimmed, spaces/hyphens -> underscore.
 * Unknown keys are rejected instead of silently ignored.
 */
export const ALLERGEN_KEYS = Object.freeze([
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
]);

const ALIASES = Object.freeze({
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  tree_nut: "tree_nut",
  tree_nuts: "tree_nut",
  treenut: "tree_nut",
  treenuts: "tree_nut",
  nuts: "tree_nut",
  nut: "tree_nut",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  gluten: "gluten",
  wheat: "gluten",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  egg: "egg",
  eggs: "egg",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
});

/** Returns the canonical key or null when the value is not a known allergen. */
export function normalizeAllergen(value) {
  const key = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return ALIASES[key] ?? null;
}

/** Normalizes a list, deduplicates, sorts and reports unknown values. */
export function normalizeAllergenList(list) {
  if (!Array.isArray(list)) return { allergens: [], unknown: [] };
  const allergens = new Set();
  const unknown = [];
  for (const entry of list) {
    const normalized = normalizeAllergen(entry);
    if (normalized) allergens.add(normalized);
    else unknown.push(entry);
  }
  return { allergens: [...allergens].sort(), unknown };
}

/**
 * Reads trusted structured allergen data from a dish row.
 * Missing, non-array or unrecognised entries are reported as uncertain so
 * callers can fail closed instead of treating them as allergen-free.
 */
export function assessDishAllergens(dish) {
  const raw = dish?.allergens;
  if (!Array.isArray(raw)) {
    return { known: false, allergens: [], invalid: [] };
  }
  const allergens = new Set();
  const invalid = [];
  for (const entry of raw) {
    const normalized = normalizeAllergen(entry);
    if (normalized) allergens.add(normalized);
    else invalid.push(entry);
  }
  return { known: invalid.length === 0, allergens: [...allergens].sort(), invalid };
}

export function dishHasAllergen(dish, allergens) {
  if (!Array.isArray(allergens) || allergens.length === 0) return false;
  const assessment = assessDishAllergens(dish);
  return allergens.some((allergen) => assessment.allergens.includes(allergen));
}
