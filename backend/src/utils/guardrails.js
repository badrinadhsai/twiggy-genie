/**
 * Backend-enforced dietary and allergen guardrails.
 * Never infer diet compatibility from dish names — use dataset fields only.
 */
import { unprocessable } from "./errors.js";
import { ALLERGEN_KEYS, assessDishAllergens, normalizeAllergen } from "./allergens.js";

export const DIET_LABELS = Object.freeze({
  veg: "vegetarian",
  nonveg: "non-vegetarian",
  jain: "Jain",
});

export function dietAllowsDish(diet, dish) {
  if (diet === "jain") return Boolean(dish.jain_friendly) && dish.veg_type === "veg";
  if (diet === "veg") return dish.veg_type === "veg";
  if (diet === "nonveg") return true;
  return false;
}

/** Throws a 422 AppError when the profile cannot order this dish. */
export function assertDishAllowedForProfile(dish, profile) {
  if (!dietAllowsDish(profile.diet, dish)) {
    const reason =
      profile.diet === "jain"
        ? "Jain profiles can only order dishes marked Jain-friendly in the dataset."
        : profile.diet === "veg"
          ? "Vegetarian profiles cannot order non-vegetarian or egg dishes."
          : "Your saved diet profile cannot order this dish.";
    throw unprocessable("DIET_RESTRICTION", `“${dish.name}” is not allowed for your ${DIET_LABELS[profile.diet] ?? profile.diet ?? "saved"} profile. ${reason}`, {
      dishId: dish.id,
      dishName: dish.name,
      profileDiet: profile.diet,
      vegType: dish.veg_type,
      jainFriendly: Boolean(dish.jain_friendly),
    });
  }

  const rawProfileAllergens = Array.isArray(profile.allergens) ? profile.allergens : [];
  const profileAllergens = new Set();
  const unknownProfileAllergens = [];
  for (const entry of rawProfileAllergens) {
    const normalized = normalizeAllergen(entry);
    if (normalized) profileAllergens.add(normalized);
    else unknownProfileAllergens.push(entry);
  }
  if (profileAllergens.size === 0 && unknownProfileAllergens.length === 0) return;

  // An unrecognised value in the saved profile means the server cannot prove
  // the dish is safe, so fail closed until the profile is corrected.
  if (unknownProfileAllergens.length > 0) {
    throw unprocessable(
      "ALLERGEN_RESTRICTION",
      `“${dish.name}” cannot be added because your saved allergen profile contains an unrecognised entry.`,
      {
        dishId: dish.id,
        dishName: dish.name,
        reason: "unknown_profile_allergen",
        unknownAllergens: unknownProfileAllergens,
      },
    );
  }

  // Missing, non-array or unrecognised dish allergen data is never treated as
  // allergen-free for a user who has allergens saved.
  const assessment = assessDishAllergens(dish);
  if (!assessment.known) {
    throw unprocessable(
      "ALLERGEN_RESTRICTION",
      `“${dish.name}” has missing or uncertain allergen information, so it cannot be added for your allergen profile.`,
      {
        dishId: dish.id,
        dishName: dish.name,
        reason: "uncertain_dish_allergen_data",
      },
    );
  }

  const matched = assessment.allergens.filter((allergen) => profileAllergens.has(allergen));
  if (matched.length > 0) {
    throw unprocessable(
      "ALLERGEN_RESTRICTION",
      `“${dish.name}” contains an allergen in your profile: ${matched.join(", ")}.`,
      { dishId: dish.id, dishName: dish.name, matchedAllergens: matched },
    );
  }
}

export { ALLERGEN_KEYS };
