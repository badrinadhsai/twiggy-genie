/**
 * Presentation normalisers shared by the API-backed catalogue, cart and
 * Genie engine. Nothing here imports the bundled dataset: runtime data comes
 * from the backend API and is shaped here into the view model the UI expects.
 *
 * - Raw API/dataset fields are preserved via spread.
 * - Aliases (restaurantId, diet, jainFriendly, prepMinutes, ...) are added.
 * - Images are local decorative fallbacks keyed by cuisine / dish name.
 * - `isVegFriendly` is derived from dish counts when the API does not supply it.
 */

const CUISINE_IMAGES = {
  "North Indian": { image: "/images/r-spice-card.webp", hero: "/images/r-spice-hero.webp" },
  "South Indian": { image: "/images/r-madras-card.webp", hero: "/images/r-madras-hero.webp" },
  Biryani: { image: "/images/r-biryani-card.webp", hero: "/images/r-biryani-hero.webp" },
  Healthy: { image: "/images/r-green-card.webp", hero: "/images/r-green-hero.webp" },
  Chinese: { image: "/images/r-wok-card.webp", hero: "/images/r-wok-hero.webp" },
  Desserts: { image: "/images/r-casa-card.webp", hero: "/images/r-casa-hero.webp" },
  Seafood: { image: "/images/r-seafood-card.webp", hero: "/images/r-seafood-hero.webp" },
  "Street Food": { image: "/images/cuisine-street-food.webp", hero: "/images/cuisine-street-food.webp" },
};

// Restaurant-name keywords take priority over cuisine so a "Biryani ..." restaurant
// never inherits an unrelated image from a broad cuisine/category mapping.
const RESTAURANT_NAME_IMAGES = [
  { pattern: /biryani/i, images: { image: "/images/r-biryani-card.webp", hero: "/images/r-biryani-hero.webp" } },
  { pattern: /dosa|idli|vada|tiffin|uttapam/i, images: { image: "/images/r-dosa-card.webp", hero: "/images/r-dosa-hero.webp" } },
  { pattern: /chaat|pani\s*puri|bhel|pav\s*bhaji/i, images: { image: "/images/r-chaat-card.webp", hero: "/images/r-chaat-hero.webp" } },
  { pattern: /coastal|seafood|fish|prawn|crab|shrimp/i, images: { image: "/images/r-seafood-card.webp", hero: "/images/r-seafood-hero.webp" } },
  { pattern: /grill|burger/i, images: { image: "/images/r-burger-card.webp", hero: "/images/r-burger-hero.webp" } },
  { pattern: /pizza/i, images: { image: "/images/cuisine-italian.webp", hero: "/images/cuisine-italian.webp" } },
  { pattern: /chinese|dragon|wok|noodle|manchurian|momos?|fried\s*rice/i, images: { image: "/images/r-wok-card.webp", hero: "/images/r-wok-hero.webp" } },
  { pattern: /\b(sweet|dessert|ice(?:\s*cream)?|cake|gulab|brownie|pastry|pudding)\b/i, images: { image: "/images/r-casa-card.webp", hero: "/images/r-casa-hero.webp" } },
  { pattern: /cafe|coffee|chai|latte|cappuccino/i, images: { image: "/images/cuisine-cafe.webp", hero: "/images/cuisine-cafe.webp" } },
];

function restaurantImages(raw) {
  const name = String(raw?.name ?? "");
  for (const entry of RESTAURANT_NAME_IMAGES) {
    if (entry.pattern.test(name)) return entry.images;
  }
  return CUISINE_IMAGES[raw?.cuisine] ?? FALLBACK_IMAGES;
}

const FALLBACK_IMAGES = { image: "/images/r-spice-card.webp", hero: "/images/r-spice-hero.webp" };

const DISH_IMAGES = {
  "Aloo Paratha": "/images/dish-awadhi-paneer-korma.webp",
  "Bhel Puri": "/images/dish-veg-dim-sums.webp",
  "Butter Chicken": "/images/dish-butter-chicken.webp",
  "Chettinad Chicken": "/images/dish-lucknowi-chicken-korma.webp",
  "Chicken Kathi Roll": "/images/dish-chicken-65.webp",
  "Chilli Paneer": "/images/dish-chilli-paneer.webp",
  "Chocolate Brownie": "/images/dish-chocolate-brownie.webp",
  "Chole Bhature": "/images/dish-awadhi-paneer-korma.webp",
  "Crab Masala": "/images/dish-thai-red-curry-paneer.webp",
  Dabeli: "/images/dish-veg-club-sandwich.webp",
  "Dal Makhani": "/images/dish-dal-makhani.webp",
  "Egg Biryani": "/images/dish-egg-dum-biryani.webp",
  "Egg Fried Rice": "/images/dish-burnt-garlic-fried-rice.webp",
  "Fish Fry": "/images/dish-chicken-65.webp",
  "Fruit Custard": "/images/dish-strawberry-panna-cotta.webp",
  "Grilled Chicken Bowl": "/images/dish-peri-peri-chicken-bowl.webp",
  "Gulab Jamun": "/images/dish-gulab-jamun.webp",
  "Hyderabadi Chicken Biryani": "/images/dish-chicken-dum-biryani.webp",
  "Idli Sambar": "/images/dish-jain-idli-vada.webp",
  "Jeera Rice": "/images/dish-rasam.webp",
  "Kadai Paneer": "/images/dish-kadai-paneer.webp",
  "Kung Pao Chicken": "/images/dish-chicken-65.webp",
  "Lemon Rice": "/images/dish-rasam.webp",
  "Masala Dosa": "/images/dish-ghee-podi-dosa.webp",
  "Medu Vada": "/images/dish-jain-idli-vada.webp",
  "Millet Khichdi": "/images/dish-jain-millet-bowl.webp",
  "Mutton Biryani": "/images/dish-chicken-dum-biryani.webp",
  "Mysore Masala Dosa": "/images/dish-ghee-podi-dosa.webp",
  "Paneer Biryani": "/images/dish-veg-dum-biryani.webp",
  "Paneer Butter Masala": "/images/dish-paneer-butter-masala.webp",
  "Paneer Tikka Salad": "/images/dish-malai-paneer-tikka.webp",
  "Pani Puri": "/images/dish-veg-dim-sums.webp",
  "Pav Bhaji": "/images/dish-awadhi-paneer-korma.webp",
  "Peanut Chikki": "/images/dish-peanut-crunch-bowl.webp",
  "Prawn Curry": "/images/dish-thai-red-curry-paneer.webp",
  "Quinoa Salad": "/images/dish-rainbow-buddha-bowl.webp",
  Rasmalai: "/images/dish-strawberry-panna-cotta.webp",
  "Rava Upma": "/images/dish-harvest-breakfast-bowl.webp",
  "Rogan Josh": "/images/dish-butter-chicken.webp",
  "Schezwan Fried Rice": "/images/dish-burnt-garlic-fried-rice.webp",
  "Sprouts Chaat": "/images/dish-rainbow-buddha-bowl.webp",
  "Vada Pav": "/images/dish-paneer-makhani-burger.webp",
  "Veg Dum Biryani": "/images/dish-veg-dum-biryani.webp",
  "Veg Hakka Noodles": "/images/dish-veg-hakka-noodles.webp",
  "Veg Manchurian": "/images/dish-thai-red-curry-paneer.webp",
  "Veg Thali (Coastal)": "/images/dish-double-trouble-combo.webp",
};

const FALLBACK_BY_DIET = {
  veg: "/images/dish-veg-dum-biryani.webp",
  egg: "/images/dish-egg-dum-biryani.webp",
  nonveg: "/images/dish-butter-chicken.webp",
};

export function slugify(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** "10:00-23:00" → "10:00 – 23:00". Display formatting only. */
export function formatOpenHours(openHours) {
  const raw = String(openHours ?? "").trim();
  const match = raw.match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
  if (!match) return raw;
  return `${match[1]} – ${match[2]}`;
}

/** Removes dataset size/portion suffixes such as "(Combo)" or "(Special)". */
export function baseDishName(name) {
  return String(name ?? "").replace(/ \((Regular|Special|Combo|Large)\)$/, "");
}

export function dishImage(name, vegType) {
  return DISH_IMAGES[baseDishName(name)] ?? FALLBACK_BY_DIET[vegType] ?? FALLBACK_BY_DIET.veg;
}

export function normalizeRestaurant(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = raw.id ?? "";
  const dishCount = Number(raw.dishCount ?? raw.dish_count ?? 0);
  const vegCount = Number(raw.vegCount ?? raw.veg_count ?? 0);
  const nonVegCount = Number(raw.nonVegCount ?? raw.non_veg_count ?? 0);
  const eggCount = Number(raw.eggCount ?? raw.egg_count ?? 0);
  const jainCount = Number(raw.jainCount ?? raw.jain_count ?? 0);
  const images = restaurantImages(raw);
  return {
    ...raw,
    id,
    slug: raw.slug ?? `${id.toLowerCase()}-${slugify(raw.name)}`,
    cuisines: raw.cuisines ?? (raw.cuisine ? [raw.cuisine] : []),
    priceRange: raw.priceRange ?? raw.price_band,
    isOpen: raw.isOpen ?? raw.is_open ?? false,
    hours: raw.hours ?? formatOpenHours(raw.open_hours),
    dishCount,
    minDishPrice: Number(raw.minDishPrice ?? raw.min_dish_price ?? 0),
    maxDishPrice: Number(raw.maxDishPrice ?? raw.max_dish_price ?? 0),
    vegCount,
    nonVegCount,
    eggCount,
    jainCount,
    vegShare: raw.vegShare ?? (dishCount > 0 ? vegCount / dishCount : 0),
    isVegFriendly: raw.isVegFriendly ?? (dishCount > 0 && vegCount * 2 >= dishCount),
    isPureVeg: raw.isPureVeg ?? (dishCount > 0 && vegCount === dishCount),
    hasJainOptions: raw.hasJainOptions ?? jainCount > 0,
    image: raw.image ?? images.image,
    heroImage: raw.heroImage ?? images.hero,
  };
}

export function normalizeDish(raw) {
  if (!raw || typeof raw !== "object") return null;
  const vegType = raw.veg_type ?? raw.vegType ?? raw.diet ?? "veg";
  return {
    ...raw,
    id: raw.id,
    restaurantId: raw.restaurantId ?? raw.restaurant_id,
    vegType,
    diet: vegType,
    jainFriendly: raw.jainFriendly ?? raw.jain_friendly ?? false,
    spice: Number(raw.spice ?? raw.spice_level ?? 0),
    prepMinutes: Number(raw.prepMinutes ?? raw.prep_minutes ?? 0),
    price: Number(raw.price ?? 0),
    allergens: Array.isArray(raw.allergens) ? raw.allergens : [],
    image: raw.image ?? dishImage(raw.name, vegType),
  };
}

export function normalizeCatalog({ restaurants = [], dishes = [] } = {}) {
  return {
    restaurants: restaurants.map(normalizeRestaurant).filter(Boolean),
    dishes: dishes.map(normalizeDish).filter(Boolean),
  };
}
