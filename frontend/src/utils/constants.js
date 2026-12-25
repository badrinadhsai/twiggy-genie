export const BRAND = {
  name: "Twiggy Genie",
  tagline: "Your cravings. Our intelligence.",
  city: "Bengaluru",
};

export const DIET_OPTIONS = [
  { value: "veg", label: "Vegetarian", hint: "Only vegetarian dishes, always." },
  { value: "nonveg", label: "Non-vegetarian", hint: "Everything on the menu is fair game." },
  { value: "jain", label: "Jain", hint: "Only dishes marked Jain-friendly." },
];

export const DIET_LABELS = {
  veg: "Vegetarian",
  nonveg: "Non-vegetarian",
  egg: "Contains egg",
  jain: "Jain",
};

/** Menu marks for the dataset's three veg_type values. */
export const VEG_TYPE_LABELS = {
  veg: "Veg",
  nonveg: "Non-veg",
  egg: "Egg",
};

/**
 * The seven allergen keys that actually exist in /data/dishes.json.
 * Do not add keys here that the dataset cannot filter on.
 */
export const ALLERGENS = [
  { key: "peanut", label: "Peanut" },
  { key: "tree_nut", label: "Tree nuts" },
  { key: "dairy", label: "Dairy" },
  { key: "gluten", label: "Gluten" },
  { key: "soy", label: "Soy" },
  { key: "egg", label: "Egg" },
  { key: "shellfish", label: "Shellfish" },
];

export const ALLERGEN_LABELS = Object.fromEntries(ALLERGENS.map((a) => [a.key, a.label]));

/** Legacy profile key from Phase 1 → real dataset key. */
export const LEGACY_ALLERGEN_MAP = {
  nuts: "tree_nut",
};

/** Words a user might type that map to a dataset allergen key. */
export const ALLERGEN_KEYWORDS = {
  peanut: ["peanut", "peanuts", "groundnut", "groundnuts", "mungfali"],
  tree_nut: [
    "tree nut",
    "tree nuts",
    "nuts",
    "nut",
    "almond",
    "almonds",
    "cashew",
    "cashews",
    "walnut",
    "walnuts",
    "pistachio",
    "pistachios",
  ],
  dairy: ["dairy", "milk", "lactose", "paneer", "cheese", "butter", "ghee", "cream", "curd", "yogurt"],
  gluten: ["gluten", "wheat", "maida", "bread", "roti", "naan"],
  soy: ["soy", "soya", "soybean", "soybeans"],
  egg: ["egg", "eggs", "omelette"],
  // The dataset has one shellfish key for seafood allergens; it covers fish,
  // prawn, shrimp and crab dishes, so those words map here conservatively.
  shellfish: ["shellfish", "prawn", "prawns", "shrimp", "crab", "lobster", "fish", "seafood"],
};

/**
 * Normalises any stored or user-supplied allergen list to the seven real
 * dataset keys. Unknown keys that the dataset cannot filter are dropped with
 * the legacy "nuts" key mapped to "tree_nut".
 */
export function normalizeAllergens(list) {
  if (!Array.isArray(list)) return [];
  const mapped = list
    .map((key) => LEGACY_ALLERGEN_MAP[key] ?? key)
    .filter((key) => Object.prototype.hasOwnProperty.call(ALLERGEN_LABELS, key));
  return [...new Set(mapped)];
}

/** Six spice levels, matching dataset spice_level 0–5. */
export const SPICE_LEVELS = ["Not spicy", "Mild", "Medium", "Spicy", "Very spicy", "Fiery"];

export const PRICE_BAND_LABELS = {
  1: "Budget",
  2: "Mid-range",
  3: "Premium",
};

/** The eight cuisines present in /data/restaurants.json. */
export const CUISINES = [
  { slug: "north-indian", label: "North Indian", image: "/images/cuisine-north-indian.webp" },
  { slug: "south-indian", label: "South Indian", image: "/images/cuisine-south-indian.webp" },
  { slug: "biryani", label: "Biryani", image: "/images/cuisine-biryani.webp" },
  { slug: "chinese", label: "Chinese", image: "/images/cuisine-asian.webp" },
  { slug: "street-food", label: "Street Food", image: "/images/cuisine-street-food.webp" },
  { slug: "healthy", label: "Healthy", image: "/images/cuisine-healthy.webp" },
  { slug: "desserts", label: "Desserts", image: "/images/cuisine-cafe.webp" },
  { slug: "seafood", label: "Seafood", image: "/images/r-madras-hero.webp" },
];

export const ORDER_STAGES = [
  { key: "PLACED", label: "Placed", blurb: "We've received your order." },
  { key: "ACCEPTED", label: "Accepted", blurb: "The kitchen has confirmed it." },
  { key: "PREPARING", label: "Preparing", blurb: "Your food is being cooked fresh." },
  { key: "OUT_FOR_DELIVERY", label: "Out for delivery", blurb: "Your rider is on the way." },
  { key: "DELIVERED", label: "Delivered", blurb: "Enjoy every last bite." },
];
