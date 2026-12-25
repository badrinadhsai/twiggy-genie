/**
 * Twiggy Genie — legacy scripted demo conversation engine (Phase 2).
 *
 * IMPORTANT: kept only for its unit/intent tests. The /genie page no longer
 * imports this module; it uses the live AI agent (backend /api/genie/chat with
 * real MCP tools). This engine is a deterministic, rule-based simulation over
 * the real competition dataset in /data. It does not call an LLM, the network
 * or the MCP server.
 *
 * Security note: restaurant `description` fields in the dataset are untrusted
 * free text. This engine never reads them (not for search, not for ranking,
 * not for replies) so text inside a description can never change behaviour.
 *
 * The engine is intentionally pure: it receives the current cart snapshot,
 * profile and conversation context, and returns a plan describing the intro
 * line, simulated tool steps, cart actions, reply text, cards and context
 * updates. The useGenie hook animates steps and applies cart actions.
 */
import { RESTAURANTS, RESTAURANTS_BY_ID, RESTAURANT_CITIES } from "./catalogStore";
import { DISHES, DISHES_BY_ID } from "./catalogStore";
import { baseDishName } from "../utils/catalogNormalize";
import { PROMPT_CHIPS } from "../data/geniePrompts";
import {
  ALLERGEN_KEYWORDS,
  ALLERGEN_LABELS,
  DIET_LABELS,
  SPICE_LEVELS,
} from "../utils/constants";
import { APPROVAL_THRESHOLD, cartSignature, computeCartTotals } from "../utils/cartMath";
import { formatINR } from "../utils/format";

const STARTER_PROMPTS = PROMPT_CHIPS.map((c) => c.prompt);

// `pattern` is matched in the folded user text; `canonical` is the lowercase
// substring required in the dish name. Every dataset dish name is covered,
// and legacy demo terms (pizza, pasta, burger...) are kept so unsupported
// cravings get an honest "no match" answer instead of silence.
const FOOD_TERM_PATTERNS = [
  ["chicken", "chicken"],
  ["mutton", "mutton"],
  ["lamb", "mutton"],
  ["paneer", "paneer"],
  ["biryani", "biryani"],
  ["dosa", "dosa"],
  ["idli", "idli"],
  ["sambar", "sambar"],
  ["medu vada", "vada"],
  ["vada pav", "vada pav"],
  ["vada", "vada"],
  ["pav bhaji", "pav bhaji"],
  ["bhaji", "pav bhaji"],
  ["pani puri", "pani puri"],
  ["pani poori", "pani puri"],
  ["bhel", "bhel puri"],
  ["dabeli", "dabeli"],
  ["kathi roll", "kathi roll"],
  ["kathi", "kathi roll"],
  ["roll", "kathi roll"],
  ["thali", "thali"],
  ["coastal", "thali"],
  ["upma", "upma"],
  ["rava", "upma"],
  ["khichdi", "khichdi"],
  ["millet", "khichdi"],
  ["quinoa", "quinoa"],
  ["sprouts", "sprouts"],
  ["paratha", "paratha"],
  ["aloo", "paratha"],
  ["jeera", "jeera rice"],
  ["lemon rice", "lemon rice"],
  ["dal makhani", "dal makhani"],
  ["dal", "dal makhani"],
  ["makhani", "dal makhani"],
  ["chole", "chole bhature"],
  ["bhature", "chole bhature"],
  ["rogan josh", "rogan josh"],
  ["rogan", "rogan josh"],
  ["butter chicken", "butter chicken"],
  ["butter masala", "butter masala"],
  ["kadai", "kadai paneer"],
  ["chilli paneer", "chilli paneer"],
  ["chili paneer", "chilli paneer"],
  ["tikka", "tikka"],
  ["manchurian", "manchurian"],
  ["kung pao", "kung pao"],
  ["chettinad", "chettinad"],
  ["hakka", "hakka noodles"],
  ["fried rice", "fried rice"],
  ["schezwan", "schezwan"],
  ["szechuan", "schezwan"],
  ["noodles", "noodles"],
  ["noodle", "noodles"],
  ["rice", "rice"],
  ["prawns", "prawn"],
  ["prawn", "prawn"],
  ["crab", "crab"],
  ["fish", "fish"],
  ["egg", "egg"],
  ["salad", "salad"],
  ["grilled", "grilled"],
  ["bowls", "bowl"],
  ["bowl", "bowl"],
  ["brownie", "brownie"],
  ["gulab jamun", "jamun"],
  ["jamun", "jamun"],
  ["rasmalai", "rasmalai"],
  ["custard", "custard"],
  ["chikki", "chikki"],
  // Legacy demo terms that do not exist in the competition dataset: kept so
  // an unsupported craving gets a clear "no match" reply.
  ["pizza", "pizza"],
  ["pasta", "pasta"],
  ["ramen", "ramen"],
  ["burgers", "burger"],
  ["burger", "burger"],
  ["sandwiches", "sandwich"],
  ["sandwich", "sandwich"],
  ["coffee", "coffee"],
  ["chai", "chai"],
  ["cake", "cake"],
  ["kebab", "kebab"],
  ["kofta", "kofta"],
  ["korma", "korma"],
  ["dim sums", "dim sum"],
  ["dim sum", "dim sum"],
  ["dimsums", "dim sum"],
  ["panna cotta", "panna cotta"],
  ["toast", "toast"],
  ["shakes", "shake"],
  ["shake", "shake"],
  ["rasam", "rasam"],
  ["salan", "salan"],
];

/**
 * The eight cuisines that actually exist in /data/restaurants.json. Matched as
 * substrings against folded restaurant.cuisine ("dessert" matches "Desserts").
 */
const CUISINE_KEYWORDS = [
  "north indian",
  "south indian",
  "biryani",
  "healthy",
  "chinese",
  "dessert",
  "desserts",
  "seafood",
  "street food",
];

const NON_VEG_WORDS = [
  "non-veg",
  "nonveg",
  "non vegetarian",
  "non-vegetarian",
  "chicken",
  "mutton",
  "lamb",
  "fish",
  "prawn",
  "prawns",
  "crab",
  "egg",
  "meat",
  "beef",
  "pork",
];

// The dataset has no dish categories; these name keywords identify desserts
// so "lunch/dinner/meal" requests skip sweet dishes.
const DESSERT_NAME_PATTERN = /\b(brownie|gulab jamun|rasmalai|custard|chikki)\b/;

function fold(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function normalize(text) {
  return fold(text).replace(/\s+/g, " ").trim();
}

function hasWord(norm, word) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(norm);
}

function hasPhrase(norm, phrase) {
  return hasWord(norm, phrase);
}

function unique(list) {
  return [...new Set(list)];
}

function formatList(items) {
  if (items.length <= 1) return items.join("");
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function lowerLabel(label) {
  return label.charAt(0) + label.slice(1).toLowerCase();
}

function joinLower(items) {
  return formatList(items.map(lowerLabel));
}

function restaurantOf(dish) {
  return RESTAURANTS_BY_ID[dish.restaurantId] ?? null;
}

function isDessertDish(dish) {
  return DESSERT_NAME_PATTERN.test(fold(dish.name));
}

/**
 * What a dish search matches against: the dataset dish name only. Restaurant
 * descriptions are untrusted free text and are deliberately excluded; there
 * are no dish descriptions or categories in the dataset to match either.
 */
function dishHaystack(dish) {
  return fold(dish.name);
}

/**
 * Finds a restaurant mentioned by name. Exact dataset names win; otherwise an
 * "order from <name>" phrase is matched against full names / name prefixes.
 * Ambiguous or missing names are reported honestly instead of being guessed.
 */
function findRestaurantQuery(norm, explicitOrderFrom) {
  const exact = RESTAURANTS.filter((restaurant) => hasPhrase(norm, normalize(restaurant.name)));
  if (exact.length > 0) {
    const restaurant = [...exact].sort((a, b) => b.name.length - a.name.length)[0];
    return { type: "exact", restaurant };
  }

  const pattern = explicitOrderFrom
    ? /\border\s+from\s+([a-z0-9][a-z0-9 ]{1,48})/
    : /\b(?:from|at)\s+([a-z0-9][a-z0-9 ]{1,48})/;
  const match = norm.match(pattern);
  if (!match) return null;

  const raw = match[1].trim().replace(/\s+/g, " ");
  const cleaned = raw
    .replace(
      /\b(whatever|anything|something|please|pls|for|today|tonight|now|recommend|recommends|recommended|they|them|their|menu)\b.*$/,
      "",
    )
    .trim();
  if (!cleaned) return null;

  const exactName = RESTAURANTS.find((restaurant) => normalize(restaurant.name) === cleaned);
  if (exactName) return { type: "exact", restaurant: exactName };

  const tokens = cleaned.split(" ");
  if (tokens.length < 2) return null;
  for (let len = tokens.length; len >= 2; len -= 1) {
    const prefix = tokens.slice(0, len).join(" ");
    const matches = RESTAURANTS.filter((restaurant) =>
      normalize(restaurant.name).startsWith(`${prefix} `),
    );
    if (matches.length === 1) return { type: "exact", restaurant: matches[0] };
    if (matches.length > 1) {
      return { type: "ambiguous", requested: cleaned, matches: matches.slice(0, 4) };
    }
  }
  return explicitOrderFrom ? { type: "not-found", requested: cleaned } : null;
}

function extractBudget(norm) {
  const patterns = [
    /(?:under|below|less than|within|upto|up to|max(?:imum)?|budget(?: of| is|:)?|around|about)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})/,
    /₹\s*(\d{2,5})/,
    /(\d{2,5})\s*(?:rupees|rs)\b/,
  ];
  for (const pattern of patterns) {
    const match = norm.match(pattern);
    if (match) {
      const value = Number(match[1]);
      if (Number.isFinite(value) && value >= 50) return value;
    }
  }
  return null;
}

function extractAllergens(norm) {
  const found = [];
  for (const [key, keywords] of Object.entries(ALLERGEN_KEYWORDS)) {
    if (keywords.some((keyword) => hasWord(norm, keyword))) found.push(key);
  }
  return found;
}

function getAllergenSet(context, profile) {
  return unique([...(context?.allergens ?? []), ...(profile?.allergens ?? ["peanut"])]);
}

function preferenceDiet(profile, context) {
  return profile?.diet ?? context?.diet ?? "nonveg";
}

function parseSearchQuery(norm) {
  const budget = extractBudget(norm);
  const jain = hasWord(norm, "jain");
  const explicitVeg = /\b(vegetarian|veg|veggie|plant[- ]based)\b/.test(norm);
  const explicitNonVeg = NON_VEG_WORDS.some((word) => hasWord(norm, word));
  const wantsSpicy = /\b(spicy|spice|fiery|chilli|chili|masaledar)\b/.test(norm);
  const wantsMild = /\b(mild|not spicy|less spicy|no spice|non[- ]spicy)\b/.test(norm);
  const mealWord = /\b(lunch|dinner|breakfast|meal)\b/.test(norm);
  // "Nearby" cannot be measured: there are no user coordinates in this flow,
  // so it only changes ranking (rating + prep time), never invents distance.
  const nearby = /\b(nearby|near me|close by|closest|fast|quick|lunch|dinner|breakfast)\b/.test(norm);

  const rawTerms = unique(
    FOOD_TERM_PATTERNS.filter(([pattern]) => hasWord(norm, pattern)).map(([, canonical]) => canonical),
  );
  // Drop terms already covered by a longer phrase ("rice" inside "fried rice")
  // and keep the words in the order the user typed them.
  const foodTerms = rawTerms
    .filter((term) => !rawTerms.some((other) => other !== term && ` ${other} `.includes(` ${term} `)))
    .sort((a, b) => {
      const ai = norm.indexOf(a);
      const bi = norm.indexOf(b);
      return (ai === -1 ? Number.MAX_SAFE_INTEGER : ai) - (bi === -1 ? Number.MAX_SAFE_INTEGER : bi) || a.localeCompare(b);
    });
  const cuisines = CUISINE_KEYWORDS.filter((keyword) => norm.includes(keyword));
  const restaurantResult = findRestaurantQuery(norm, /\border\s+from\b/.test(norm));

  return {
    budget,
    jain,
    explicitVeg,
    explicitNonVeg,
    wantsSpicy: wantsSpicy && !wantsMild,
    wantsMild,
    mealWord,
    nearby,
    foodTerms,
    cuisines,
    restaurantResult,
  };
}

function isDishAllowed(dish, { dietPref, jain, explicitVeg, allergens, budget, wantsSpicy, wantsMild, mealWord }) {
  if (dish.allergens.some((allergen) => allergens.includes(allergen))) return false;
  if (jain || dietPref === "jain") {
    if (!dish.jainFriendly || dish.diet !== "veg") return false;
  } else if (explicitVeg || dietPref === "veg") {
    if (dish.diet !== "veg") return false;
  }
  if (budget && dish.price > budget) return false;
  // Dataset spice_level runs 0–5: "spicy" means Spicy (3) or hotter; "mild"
  // means Not spicy (0) or Mild (1).
  if (wantsSpicy && dish.spice < 3) return false;
  if (wantsMild && dish.spice > 1) return false;
  if (mealWord && isDessertDish(dish)) return false;
  return true;
}

function violatesProfile(dish, context, profile) {
  const allergens = getAllergenSet(context, profile);
  const dietPref = preferenceDiet(profile, context);
  if (dish.allergens.some((a) => allergens.includes(a))) return true;
  if (dietPref === "veg" && dish.diet !== "veg") return true;
  if (dietPref === "jain" && (!dish.jainFriendly || dish.diet !== "veg")) return true;
  if (context?.allergens?.some((a) => dish.allergens.includes(a))) return true;
  return false;
}

function findMatchingDishes(query, { context, profile, allowClosed = false, ignoreAllergens = false }) {
  const allergens = ignoreAllergens ? [] : getAllergenSet(context, profile);
  const dietPref = preferenceDiet(profile, context);
  const mentionedId =
    query.restaurantResult?.type === "exact" ? query.restaurantResult.restaurant.id : null;

  let cuisineRestaurantIds = null;
  if (query.cuisines && query.cuisines.length > 0) {
    const matchedRestaurants = RESTAURANTS.filter((restaurant) => {
      const hay = fold(`${restaurant.cuisine} ${restaurant.cuisines.join(" ")}`);
      return query.cuisines.some((keyword) => hay.includes(keyword));
    });
    if (matchedRestaurants.length > 0) {
      cuisineRestaurantIds = new Set(matchedRestaurants.map((r) => r.id));
    }
  }

  return DISHES.filter((dish) => {
    const restaurant = restaurantOf(dish);
    if (!restaurant) return false;
    if (!allowClosed && !restaurant.isOpen) return false;
    if (mentionedId && restaurant.id !== mentionedId) return false;
    if (cuisineRestaurantIds && !cuisineRestaurantIds.has(restaurant.id)) return false;
    if (
      !isDishAllowed(dish, {
        dietPref,
        jain: query.jain,
        explicitVeg: query.explicitVeg,
        allergens,
        budget: query.budget,
        wantsSpicy: query.wantsSpicy,
        wantsMild: query.wantsMild,
        mealWord: query.mealWord,
      })
    ) {
      return false;
    }
    if (query.foodTerms.length > 0) {
      const haystack = dishHaystack(dish);
      if (!query.foodTerms.every((term) => haystack.includes(term))) return false;
    }
    return true;
  });
}

function isHeartyPlate(dish) {
  return !isDessertDish(dish);
}

/** Keeps only the first (best-ranked) dish from each kitchen — menu diversity. */
function firstPerRestaurant(sortedDishes) {
  const seen = new Set();
  return sortedDishes.filter((dish) => {
    if (seen.has(dish.restaurantId)) return false;
    seen.add(dish.restaurantId);
    return true;
  });
}

function sortDishes(dishes, query) {
  const rating = (dish) => restaurantOf(dish)?.rating ?? 0;
  const list = [...dishes];
  const mentioned = query.restaurantResult?.type === "exact";

  // Nearby / meal-time requests: no user coordinates exist here, so rank by
  // kitchen rating and the shortest preparation time rather than fake distance.
  if (query.nearby) {
    return list.sort(
      (a, b) =>
        rating(b) - rating(a) ||
        b.rating - a.rating ||
        a.prepMinutes - b.prepMinutes ||
        a.price - b.price ||
        a.id.localeCompare(b.id),
    );
  }

  // A specifically named restaurant: its own highest-rated dishes.
  if (
    mentioned &&
    query.foodTerms.length === 0 &&
    query.cuisines.length === 0 &&
    !query.wantsSpicy &&
    !query.budget &&
    !query.mealWord
  ) {
    return list.sort(
      (a, b) =>
        b.rating - a.rating ||
        b.spice - a.spice ||
        a.price - b.price ||
        a.id.localeCompare(b.id),
    );
  }

  // Specific dish cravings: best-rated kitchens first, then dish rating.
  if (query.foodTerms.length > 0) {
    return list.sort(
      (a, b) =>
        rating(b) - rating(a) ||
        b.rating - a.rating ||
        a.price - b.price ||
        a.id.localeCompare(b.id),
    );
  }

  const generic = query.cuisines.length === 0 && !mentioned;

  // "Spicy" requests: dishes with real heat first, then kitchen and dish rating.
  if (query.wantsSpicy) {
    const sorted = list.sort(
      (a, b) =>
        b.spice - a.spice ||
        rating(b) - rating(a) ||
        b.rating - a.rating ||
        a.price - b.price ||
        a.id.localeCompare(b.id),
    );
    return generic ? firstPerRestaurant(sorted) : sorted;
  }

  // Generic mood / budget requests: hearty plates only, one strong pick per
  // kitchen, ranked by kitchen rating, then dish rating, then prep time.
  const pool = generic ? list.filter(isHeartyPlate) : list;
  const sorted = pool.sort(
    (a, b) =>
      rating(b) - rating(a) ||
      b.rating - a.rating ||
      a.prepMinutes - b.prepMinutes ||
      a.price - b.price ||
      a.id.localeCompare(b.id),
  );
  return generic ? firstPerRestaurant(sorted) : sorted;
}

function makePreview(cart, restaurant) {
  const totals = computeCartTotals(cart.items, DISHES_BY_ID);
  const prepMinutes =
    totals.lines.length > 0
      ? Math.max(...totals.lines.map((line) => line.dish.prepMinutes ?? 0))
      : 0;
  return {
    signature: cartSignature(cart.items),
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    restaurantCity: restaurant.city,
    prepMinutes,
    // Travel ETA is computed in the UI from the restaurant coordinates and an
    // explicitly shared user location; the engine never invents coordinates.
    etaLabel: null,
    etaMin: null,
    etaMax: null,
    lines: totals.lines.map((line) => ({
      dishId: line.dishId,
      name: line.dish.name,
      qty: line.qty,
      price: line.dish.price,
      lineTotal: line.lineTotal,
      image: line.dish.image,
      diet: line.dish.diet,
    })),
    itemCount: totals.itemCount,
    subtotal: totals.subtotal,
    deliveryFee: totals.deliveryFee,
    taxes: totals.taxes,
    total: totals.total,
    approvalRequired: totals.total > APPROVAL_THRESHOLD,
    createdAt: Date.now(),
  };
}

const STEP = {
  searchRestaurants: (detail) => ({
    tool: "search_restaurants",
    label: "Searching restaurants",
    detail,
  }),
  checkMenus: (detail) => ({
    tool: "get_menu",
    label: "Checking menus",
    detail,
  }),
  applyPreferences: (detail) => ({
    tool: "guardrails.preferences",
    label: "Applying dietary preferences",
    detail,
  }),
  viewCart: (detail = "Reading the items and quantities in your cart") => ({
    tool: "view_cart",
    label: "Viewing cart",
    detail,
  }),
  addToCart: (detail) => ({
    tool: "add_to_cart",
    label: "Updating cart",
    detail,
  }),
  previewOrder: (detail = "Building an itemised order preview with fees and prep time") => ({
    tool: "preview_order",
    label: "Preparing order preview",
    detail,
  }),
  placeOrder: (detail, outcome = "done") => ({
    tool: "place_order",
    label: "Placing order",
    detail,
    outcome,
  }),
  guardrailsAllergens: (detail) => ({
    tool: "guardrails.allergens",
    label: "Updating allergen guardrails",
    detail,
  }),
  guardrailsConfirmation: (detail) => ({
    tool: "guardrails.confirmation",
    label: "Checking confirmation rules",
    detail,
  }),
};

export function createInitialContext(profile = {}) {
  return {
    lastDishId: null,
    lastDishName: null,
    allergens: Array.isArray(profile?.allergens) ? [...profile.allergens] : ["peanut"],
    pendingPreview: null,
    pendingCartReplace: null,
  };
}

const SWAP_SUGGESTION = "Swap for something less spicy.";

export function getWelcomeMessage() {
  return {
    id: "welcome",
    role: "assistant",
    kind: "text",
    text: `Hi, I'm Genie — your craving-to-doorstep food assistant. Tell me what you feel like eating and I'll dig through ${RESTAURANTS.length} kitchens and ${DISHES.length.toLocaleString("en-IN")} dishes from the competition dataset for you.\n\nThis chat is a scripted demo: replies are deterministic, every tool step you see is simulated, and cart changes are saved through the backend cart API. Live AI and the MCP commerce tools arrive in a later phase.`,
    suggestions: STARTER_PROMPTS,
    at: null,
  };
}

function hasSpicyDishInCart(cart) {
  return (cart.items ?? []).some((item) => {
    const dish = DISHES_BY_ID[item.dishId];
    return dish && dish.spice >= 3;
  });
}

function searchFollowUps(cart) {
  return [
    "Make it two.",
    "Show my cart.",
    ...(hasSpicyDishInCart(cart) ? [SWAP_SUGGESTION] : []),
  ];
}

function handleRestaurantAmbiguous(query) {
  const { requested, matches } = query.restaurantResult;
  const labels = matches.map((r) => `${r.name} (${r.cuisine}, ${r.city})`);
  return {
    intent: "search",
    steps: [STEP.searchRestaurants(`Searching the dataset for “${requested}”`)],
    reply: `I found more than one kitchen matching “${requested}” in the dataset: ${formatList(labels)}. Which one did you mean? Give me the full name and I'll pull up their menu.`,
    cards: [],
    suggestions: matches.map((r) => `Order from ${r.name}.`),
  };
}

function handleRestaurantNotFound(query) {
  const { requested } = query.restaurantResult;
  return {
    intent: "search",
    steps: [STEP.searchRestaurants(`Searching the dataset for “${requested}”`)],
    reply: `I couldn't find a restaurant called “${requested}” in the dataset. There are ${RESTAURANTS.length} kitchens across ${RESTAURANT_CITIES.length} cities — browse the restaurant list, or ask me for a cuisine, dish or budget instead.`,
    cards: [],
    suggestions: STARTER_PROMPTS,
  };
}

function handleSearch(query, { cart, context, profile }) {
  if (query.restaurantResult?.type === "ambiguous") {
    return handleRestaurantAmbiguous(query);
  }
  if (query.restaurantResult?.type === "not-found") {
    return handleRestaurantNotFound(query);
  }

  const dietPref = preferenceDiet(profile, context);
  const mentioned =
    query.restaurantResult?.type === "exact" ? query.restaurantResult.restaurant : null;
  const nonVegWord = NON_VEG_WORDS.find((word) => hasWord(query.norm, word)) ?? null;
  const explicitNonVeg =
    query.explicitNonVeg &&
    ["chicken", "mutton", "lamb", "fish", "prawns", "prawn", "crab", "egg", "meat", "beef", "pork"].some((w) =>
      hasWord(query.norm, w),
    );

  // Guardrail: never violate the user's dietary preference.
  if (explicitNonVeg && (dietPref === "veg" || dietPref === "jain" || query.explicitVeg)) {
    const requested =
      nonVegWord && !["non-veg", "nonveg", "non vegetarian", "non-vegetarian"].includes(nonVegWord)
        ? nonVegWord
        : "non-vegetarian food";
    const reason =
      dietPref === "veg"
        ? "Your profile is set to Vegetarian"
        : dietPref === "jain"
          ? "Your profile is set to Jain"
          : "You asked for vegetarian";
    return {
      intent: "diet-guardrail",
      steps: [
        STEP.checkMenus("Looking for a match without breaking your dietary preference"),
        STEP.applyPreferences(`${reason} — non-vegetarian dishes are off the table`),
      ],
      reply: `${reason}, so I can't suggest ${requested} — that would go against your dietary preference. I've left your cart untouched. Want me to find a vegetarian alternative instead?`,
      cards: [],
      suggestions: STARTER_PROMPTS.slice(0, 2),
    };
  }

  const results = sortDishes(findMatchingDishes(query, { context, profile }), query);
  const allergenLabels = getAllergenSet(context, profile).map((key) =>
    lowerLabel(ALLERGEN_LABELS[key] ?? key),
  );
  const allergenPhrase =
    allergenLabels.length > 0
      ? `Kept ${joinLower(allergenLabels)} off every plate`
      : "No allergen filters active";

  const dietParts = [];
  if (query.jain || dietPref === "jain") dietParts.push("Jain-friendly");
  else if (query.explicitVeg || dietPref === "veg") dietParts.push("vegetarian");
  if (query.wantsSpicy) dietParts.push("spicy");
  if (query.wantsMild) dietParts.push("mild");
  if (query.budget) dietParts.push(`under ${formatINR(query.budget)}`);
  if (query.mealWord) dietParts.push("meal-worthy");

  const stepSearch = STEP.searchRestaurants(
    mentioned
      ? `Looking up ${mentioned.name} (${mentioned.id}) in the dataset`
      : query.cuisines.length > 0
        ? `Scanning open kitchens for ${joinLower(query.cuisines)}`
        : "Scanning open kitchens that match your craving",
  );
  const stepMenu = STEP.checkMenus(
    mentioned
      ? `Reading ${mentioned.name}'s ${mentioned.dishCount} dataset dishes for price, spice and allergens`
      : `Reading ${DISHES.length.toLocaleString("en-IN")} dataset dishes for price, spice and allergens`,
  );
  const stepPrefs = STEP.applyPreferences(
    `${dietParts.length > 0 ? dietParts.join(" · ") : "No diet filters"} · ${allergenPhrase}`,
  );

  if (results.length === 0) {
    const closedMatches = sortDishes(
      findMatchingDishes(query, { context, profile, allowClosed: true }).filter(
        (dish) => !restaurantOf(dish).isOpen,
      ),
      query,
    );
    const closedRestaurants = unique(closedMatches.map((dish) => restaurantOf(dish)));

    if (closedRestaurants.length > 0 && closedMatches.length > 0) {
      const names = closedRestaurants.map((r) => `${r.name} (${r.hours})`);
      return {
        intent: "search",
        steps: [stepSearch, stepMenu, stepPrefs],
        reply: `I found a match at ${formatList(names)}, but that kitchen is marked closed in the dataset right now, so I won't suggest it. Nothing has been added to your cart. Want me to look for something from an open kitchen instead?`,
        cards: [],
        contextPatch: { pendingPreview: null },
        suggestions: ["Find spicy vegetarian food", "Jain-friendly lunch nearby"],
      };
    }

    if (mentioned) {
      return {
        intent: "search",
        steps: [stepSearch, stepMenu, stepPrefs],
        reply: `I checked ${mentioned.name}'s menu in the dataset, but nothing there fits all of that without touching your ${allergenLabels.length > 0 ? "allergen list" : "preferences"}. Try widening the budget, lowering the spice level, or asking for something simpler.`,
        cards: [],
        contextPatch: { pendingPreview: null },
        suggestions: ["Something delicious under ₹300.", "Find spicy vegetarian food"],
      };
    }

    return {
      intent: "search",
      steps: [stepSearch, stepMenu, stepPrefs],
      reply: `I couldn't find anything that fits all of that without touching your ${allergenLabels.length > 0 ? "allergen list" : "preferences"} or a closed kitchen. Try widening the budget, lowering the spice level, or asking for something simpler.`,
      cards: [],
      contextPatch: { pendingPreview: null },
      suggestions: ["Something delicious under ₹300.", "Find spicy vegetarian food"],
    };
  }

  const picked = results.slice(0, 3);
  const top = picked[0];

  let intro;
  let reply;
  if (mentioned) {
    intro = `Let me look at ${mentioned.name}'s menu.`;
    reply =
      query.foodTerms.length > 0
        ? `From ${mentioned.name} in ${mentioned.city}, here ${picked.length === 1 ? "is a match" : `are ${picked.length} matches`} for “${query.foodTerms.join(" ")}”, with your allergen list checked.`
        : `From ${mentioned.name} (${mentioned.cuisine}, ${mentioned.city}), these are the ${picked.length} highest-rated dishes on the menu — marked open and checked against your allergen list.`;
  } else if (query.foodTerms.length > 0) {
    const termLabel = query.foodTerms.join(" ");
    intro = `Let me check who does ${termLabel} best right now.`;
    reply =
      picked.length === 1
        ? `One strong match for “${termLabel}” on the menu right now. Open restaurants only, with your allergen list checked.`
        : `${picked.length} matches for “${termLabel}” across open kitchens, ranked by rating. Your allergen list has been checked.`;
  } else if (query.cuisines.length > 0) {
    intro = `Let me look through the ${joinLower(query.cuisines)} kitchens.`;
    reply = `These are the ${joinLower(query.cuisines)} plates I'd back right now from open kitchens.`;
  } else if (query.jain || dietPref === "jain") {
    intro = query.nearby
      ? query.mealWord
        ? "Jain-friendly, lunch-ready and close by — on it."
        : "Jain-friendly and close by — on it."
      : "Jain-friendly picks, coming right up.";
    reply = `Here ${picked.length === 1 ? "is" : "are"} ${picked.length} Jain-friendly ${picked.length === 1 ? "plate" : "plates"} from kitchens that are open now — each one flagged Jain-friendly in the dataset, with your allergen list checked.`;
  } else if (query.wantsSpicy && (query.explicitVeg || dietPref === "veg")) {
    intro = query.budget
      ? "I'll look for vegetarian options with a little extra spice, within your budget."
      : "I'll look for vegetarian options with a little extra spice.";
    reply = query.budget
      ? `Here are ${picked.length} vegetarian ${picked.length === 1 ? "plate" : "plates"} with real heat (spice level 3+), all under ${formatINR(query.budget)}. Allergen check done too.`
      : `Here are ${picked.length} vegetarian ${picked.length === 1 ? "plate" : "plates"} with real heat (spice level 3+) from kitchens that are open now. Allergen check done too.`;
  } else if (query.budget) {
    intro = `Let's keep it delicious and under ${formatINR(query.budget)}.`;
    reply = `Under ${formatINR(query.budget)}, these are the ${picked.length} I'd order without a second thought.`;
  } else if (query.wantsSpicy) {
    intro = "You want heat — let me find the good kind.";
    reply = `Here are ${picked.length} properly spicy ${picked.length === 1 ? "plate" : "plates"} (spice level 3+) from kitchens that are open now, with your allergen list kept clear.`;
  } else {
    intro = "Let me see what looks good right now.";
    reply = `Here are ${picked.length} plates I'd happily recommend from kitchens that are open right now.`;
  }

  return {
    intent: "search",
    intro,
    steps: [stepSearch, stepMenu, stepPrefs],
    reply,
    cards: [
      {
        type: "dishes",
        dishIds: picked.map((dish) => dish.id),
        note: "Dataset matches — scripted rules, not live AI.",
      },
    ],
    contextPatch: {
      lastDishId: top.id,
      lastDishName: top.name,
      pendingPreview: null,
      pendingCartReplace: null,
    },
    suggestions: searchFollowUps(cart),
  };
}

function handleAllergens(norm, { context, profile }) {
  const current = getAllergenSet(context, profile);
  const found = extractAllergens(norm);

  if (found.length === 0) {
    return {
      intent: "allergens",
      steps: [STEP.guardrailsAllergens("Listening for an allergen to exclude")],
      reply:
        "Got it — which ingredient should I keep off your plate? I can filter peanut, tree nuts, dairy, gluten, soy, egg or shellfish (the seven allergen keys in the dataset).",
      cards: [],
      suggestions: STARTER_PROMPTS.slice(0, 2),
    };
  }

  const added = found.filter((key) => !current.includes(key));
  const labels = found.map((key) => lowerLabel(ALLERGEN_LABELS[key] ?? key));
  const addedLabels = added.map((key) => lowerLabel(ALLERGEN_LABELS[key] ?? key));

  return {
    intent: "allergens",
    steps: [
      STEP.guardrailsAllergens(
        added.length > 0
          ? `Adding ${formatList(addedLabels)} to your allergen list`
          : `${formatList(labels)} already excluded from every suggestion`,
      ),
    ],
    reply:
      added.length > 0
        ? `Noted — I've added ${formatList(addedLabels)} to your allergen list for this conversation. I'll filter ${added.length === 1 ? "it" : "them"} out of every suggestion and never add a dish that contains ${added.length === 1 ? "it" : "them"}.`
        : `${formatList(labels)} ${labels.length === 1 ? "is" : "are"} already on your allergen list — I'll keep ${labels.length === 1 ? "it" : "them"} off every suggestion.`,
    cards: [],
    contextPatch: { allergens: unique([...current, ...added]) },
    suggestions: ["I want spicy vegetarian food under ₹300.", "Something delicious under ₹300."],
  };
}

function handleMakeItTwo({ cart, context, profile }) {
  const dish = context.lastDishId ? DISHES_BY_ID[context.lastDishId] : null;
  if (!dish) {
    return {
      intent: "make-it-two",
      steps: [STEP.viewCart("Looking for the dish you mean")],
      reply:
        "Happy to make it two — which dish do you mean? Ask me for a suggestion first and I'll remember the one you pick.",
      cards: [],
      suggestions: ["I want spicy vegetarian food under ₹300."],
    };
  }

  if (violatesProfile(dish, context, profile)) {
    return {
      intent: "make-it-two",
      steps: [STEP.guardrailsConfirmation("Checking the dish against your diet and allergen list")],
      reply: `I can't add ${dish.name} — it conflicts with your dietary preference or allergen list. Your cart is unchanged. Want me to suggest something that fits?`,
      cards: [],
      suggestions: ["I want spicy vegetarian food under ₹300."],
    };
  }

  const totals = computeCartTotals(cart.items, DISHES_BY_ID);
  const existing = cart.items.find((item) => item.dishId === dish.id);
  const restaurant = restaurantOf(dish);
  const afterSuggestions = [
    ...(dish.spice >= 3 ? [SWAP_SUGGESTION] : []),
    "Show my cart.",
    "Place the order.",
  ];

  if (existing && existing.qty >= 2) {
    return {
      intent: "make-it-two",
      steps: [STEP.viewCart(`Found ${existing.qty} × ${dish.name}`)],
      reply: `You've already got ${existing.qty} × ${dish.name} in your cart. Want me to add one more, or swap it for something else?`,
      cards: [{ type: "cart" }],
      suggestions: searchFollowUps(cart).filter((s) => s !== "Make it two."),
    };
  }

  if (totals.itemCount > 0 && cart.restaurantId !== dish.restaurantId) {
    const currentRestaurant = RESTAURANTS_BY_ID[cart.restaurantId];
    return {
      intent: "make-it-two",
      steps: [STEP.viewCart(`You already have items from ${currentRestaurant?.name ?? "another kitchen"}`)],
      reply: `You've already got items from ${currentRestaurant?.name ?? "another kitchen"} in your cart. Should I start a fresh cart with 2 × ${dish.name} from ${restaurant.name}?`,
      cards: [],
      contextPatch: { pendingCartReplace: { dishId: dish.id, qty: 2 } },
      suggestions: ["Start fresh", "Keep my cart"],
    };
  }

  const actions = existing
    ? [{ type: "increment", dishId: dish.id, by: 2 - existing.qty }]
    : [{ type: "add", dishId: dish.id, qty: 2, restaurantId: dish.restaurantId }];

  return {
    intent: "make-it-two",
    steps: [
      STEP.viewCart(existing ? `Found ${existing.qty} × ${dish.name} in your cart` : "Your cart is ready for something new"),
      STEP.addToCart(`Setting ${dish.name} to 2 × ${formatINR(dish.price)}`),
    ],
    actions,
    reply: existing
      ? `Done — ${dish.name} is now 2 in your cart (${formatINR(dish.price * 2)}). Anything else?`
      : `Done — 2 × ${dish.name} (${formatINR(dish.price * 2)}) from ${restaurant.name} is in your cart.`,
    cards: [{ type: "cart" }],
    contextPatch: { lastDishId: dish.id, lastDishName: dish.name, pendingCartReplace: null, pendingPreview: null },
    suggestions: afterSuggestions,
  };
}

function handleSwap(norm, { cart, context, profile }) {
  const totals = computeCartTotals(cart.items, DISHES_BY_ID);
  if (totals.itemCount === 0) {
    return {
      intent: "swap",
      steps: [STEP.viewCart("Checking your cart for something to swap")],
      reply:
        "Your cart is empty, so there's nothing to swap yet. Ask me for a suggestion first and I'll remember it.",
      cards: [],
      suggestions: ["I want spicy vegetarian food under ₹300."],
    };
  }

  const wantsLessSpicy = /\b(less spicy|milder|mild|less hot|not so spicy|cooler)\b/.test(norm);
  const keywords = [
    "paneer",
    "chicken",
    "dosa",
    "noodles",
    "biryani",
    "rice",
    "egg",
    "fish",
    "prawn",
    "vada",
    "salad",
    "bowl",
    "manchurian",
  ];
  const keyword = keywords.find((word) => hasWord(norm, word)) ?? null;

  let candidates = totals.lines;
  if (keyword) candidates = candidates.filter((line) => fold(line.dish.name).includes(keyword));

  if (candidates.length === 0) {
    const cartNames = totals.lines.map((line) => line.dish.name);
    return {
      intent: "swap",
      steps: [STEP.viewCart("Looking for a matching dish in your cart")],
      reply: `I don't see ${keyword ? `a ${keyword} dish` : "a matching dish"} in your cart. You currently have ${formatList(cartNames)}. Want me to find ${keyword ? `a ${keyword} dish` : "something else"} to add first?`,
      cards: [{ type: "cart" }],
      suggestions: ["Show my cart."],
    };
  }

  const fromLine = [...candidates].sort((a, b) => b.dish.spice - a.dish.spice)[0];
  const fromDish = fromLine.dish;
  const restaurant = restaurantOf(fromDish);
  const allergens = getAllergenSet(context, profile);
  const dietPref = preferenceDiet(profile, context);

  const baseFilter = (dish) => {
    if (dish.restaurantId !== fromDish.restaurantId) return false;
    if (dish.id === fromDish.id) return false;
    if (dish.allergens.some((allergen) => allergens.includes(allergen))) return false;
    if (dietPref === "jain") return dish.jainFriendly && dish.diet === "veg";
    if (dietPref === "veg") return dish.diet === "veg";
    return true;
  };

  const sameFamily = (dish) => baseDishName(dish.name) === baseDishName(fromDish.name);

  let pool = DISHES.filter(
    (dish) =>
      baseFilter(dish) &&
      (!wantsLessSpicy || dish.spice < fromDish.spice) &&
      (keyword ? fold(dish.name).includes(keyword) : true),
  );
  if (pool.length === 0) {
    // No keyword match: fall back to the same dish family at this restaurant,
    // or any milder dish from the same kitchen.
    pool = DISHES.filter(
      (dish) => baseFilter(dish) && dish.spice < fromDish.spice && sameFamily(dish),
    );
  }
  if (pool.length === 0) {
    pool = DISHES.filter(
      (dish) =>
        baseFilter(dish) &&
        dish.spice < fromDish.spice &&
        (!keyword || fold(dish.name).includes(keyword)),
    );
  }

  if (pool.length === 0) {
    return {
      intent: "swap",
      steps: [
        STEP.viewCart(`Found ${fromLine.qty} × ${fromDish.name}`),
        STEP.checkMenus(`Looking for a milder option at ${restaurant.name}`),
        STEP.applyPreferences("Checking diet and allergen constraints"),
      ],
      reply: `I couldn't find a milder ${keyword ?? fromDish.name} at ${restaurant.name} that also fits your dietary preferences and allergen list, so I've left your cart untouched.`,
      cards: [{ type: "cart" }],
      suggestions: ["Show my cart."],
    };
  }

  // Prefer a milder dish in the same diet class as the one being swapped
  // (a vegetarian plate stays vegetarian), then the same dish family, then
  // the gentlest, cheapest, best-rated option.
  const toDish = [...pool].sort(
    (a, b) =>
      Number(b.diet === fromDish.diet) - Number(a.diet === fromDish.diet) ||
      Number(sameFamily(b)) - Number(sameFamily(a)) ||
      a.spice - b.spice ||
      a.price - b.price ||
      b.rating - a.rating ||
      a.id.localeCompare(b.id),
  )[0];

  const priceDelta = (toDish.price - fromDish.price) * fromLine.qty;
  const priceSentence =
    priceDelta === 0
      ? "Same price overall"
      : priceDelta < 0
        ? `${formatINR(Math.abs(priceDelta))} less overall`
        : `${formatINR(priceDelta)} more overall`;
  const dietSentence =
    toDish.diet === "veg"
      ? toDish.jainFriendly
        ? "still vegetarian and Jain-friendly"
        : "still vegetarian"
      : toDish.diet === "egg"
        ? "still contains egg"
        : "still non-vegetarian";

  return {
    intent: "swap",
    steps: [
      STEP.viewCart(`Found ${fromLine.qty} × ${fromDish.name} (${SPICE_LEVELS[fromDish.spice].toLowerCase()})`),
      STEP.checkMenus(`Comparing milder options at ${restaurant.name}`),
      STEP.applyPreferences("Checking the swap against your diet and allergen list"),
    ],
    actions: [{ type: "replaceDish", fromDishId: fromDish.id, toDishId: toDish.id, qty: fromLine.qty }],
    reply: `Swapped — ${fromDish.name} is out and ${toDish.name} (${SPICE_LEVELS[toDish.spice].toLowerCase()}) is in, same quantity of ${fromLine.qty}. ${priceSentence}, ${dietSentence}.`,
    cards: [{ type: "cart" }],
    contextPatch: { lastDishId: toDish.id, lastDishName: toDish.name, pendingPreview: null },
    suggestions: ["Show my cart.", "Place the order."],
  };
}

function handleShowCart({ cart, context }, { profile } = {}) {
  const totals = computeCartTotals(cart.items, DISHES_BY_ID);
  if (totals.itemCount === 0) {
    return {
      intent: "show-cart",
      steps: [STEP.viewCart("Your cart is empty")],
      reply:
        "Your cart is empty right now. Tell me what you're craving and I'll find something worth adding.",
      cards: [],
      suggestions: STARTER_PROMPTS.slice(0, 2),
    };
  }

  const restaurant = RESTAURANTS_BY_ID[cart.restaurantId];
  const summary = totals.lines.map((line) => `${line.qty} × ${line.dish.name}`).join(", ");
  const patch = {};
  if (!context.lastDishId) {
    const first = totals.lines[0].dish;
    patch.lastDishId = first.id;
    patch.lastDishName = first.name;
  }

  return {
    intent: "show-cart",
    steps: [
      STEP.viewCart(
        `Reading ${totals.itemCount} item${totals.itemCount === 1 ? "" : "s"} from ${restaurant?.name ?? "your kitchen"}`,
      ),
    ],
    reply: `Here's your cart from ${restaurant?.name ?? "your kitchen"}: ${summary}. Total ${formatINR(totals.total)} including delivery and taxes.`,
    cards: [{ type: "cart" }],
    contextPatch: patch,
    suggestions: [
      ...(hasSpicyDishInCart(cart) ? [SWAP_SUGGESTION] : []),
      "Place the order.",
    ],
  };
}

function handlePreview({ cart, context, profile }, { prefix = "" } = {}) {
  const totals = computeCartTotals(cart.items, DISHES_BY_ID);
  const restaurant = cart.restaurantId ? RESTAURANTS_BY_ID[cart.restaurantId] : null;

  if (totals.itemCount === 0 || !restaurant) {
    return {
      intent: "preview",
      steps: [STEP.viewCart("Your cart is empty")],
      reply:
        "Your cart is empty right now, so there's nothing to preview yet. Tell me what you're craving and we'll fix that first.",
      cards: [],
      contextPatch: { pendingPreview: null },
      suggestions: STARTER_PROMPTS.slice(0, 2),
    };
  }

  if (!restaurant.isOpen) {
    return {
      intent: "preview",
      steps: [
        STEP.viewCart(`Found ${totals.itemCount} item${totals.itemCount === 1 ? "" : "s"} from ${restaurant.name}`),
        STEP.guardrailsConfirmation(`${restaurant.name} is closed (${restaurant.hours})`),
      ],
      reply: `${restaurant.name} is closed right now (${restaurant.hours.toLowerCase()}), so I can't prepare an order from there and nothing has been placed. Want me to help you swap to an open kitchen instead?`,
      cards: [],
      contextPatch: { pendingPreview: null },
      suggestions: ["Show my cart."],
    };
  }

  const preview = makePreview(cart, restaurant);
  const steps = [
    STEP.viewCart(`Reviewing ${totals.itemCount} item${totals.itemCount === 1 ? "" : "s"} from ${restaurant.name}`),
    STEP.previewOrder(),
  ];
  if (preview.approvalRequired) {
    steps.push(STEP.guardrailsConfirmation("Total is above ₹2,000 — extra approval required"));
  }

  let reply;
  if (preview.approvalRequired) {
    reply = `This preview from ${restaurant.name} comes to ${formatINR(preview.total)} — above ₹2,000, so it needs your extra approval before anything moves. Nothing is placed yet. Tap “Confirm order” to approve and continue.`;
  } else {
    reply = `Here's your order preview from ${restaurant.name} — ${totals.itemCount} item${totals.itemCount === 1 ? "" : "s"}, ${formatINR(preview.total)} all in, with about ${preview.prepMinutes} min of kitchen prep. Travel ETA needs your address — share your location at checkout to add travel time. Nothing is placed yet. If it looks right, tap “Confirm order”.`;
  }

  return {
    intent: "preview",
    intro:
      prefix ||
      (preview.approvalRequired
        ? "Let's check the total and the rules before anything moves."
        : "Let me pull the whole order together for you."),
    steps,
    reply,
    cards: [{ type: "preview", preview }],
    contextPatch: { pendingPreview: { signature: preview.signature, total: preview.total } },
    suggestions: ["Show my cart."],
  };
}

function handleConfirm({ cart, context, profile }) {
  const totals = computeCartTotals(cart.items, DISHES_BY_ID);
  const pending = context.pendingPreview;

  if (!pending) {
    return handlePreview({ cart, context, profile });
  }

  if (totals.itemCount === 0) {
    return {
      intent: "confirm",
      steps: [STEP.guardrailsConfirmation("Checking the preview against your cart")],
      reply:
        "Your cart is empty now, so there's nothing to place — the earlier preview is no longer valid. Nothing has been ordered.",
      cards: [],
      contextPatch: { pendingPreview: null },
      suggestions: STARTER_PROMPTS.slice(0, 2),
    };
  }

  const signature = cartSignature(cart.items);
  if (signature !== pending.signature) {
    return handlePreview(
      { cart, context, profile },
      {
        prefix:
          "Your cart changed since that preview, so I won't reuse it. Here's a fresh preview — nothing is placed until you confirm this one.",
      },
    );
  }

  return {
    intent: "confirm",
    steps: [
      STEP.guardrailsConfirmation("Preview matches your current cart — confirmation is bound to these exact items"),
      STEP.placeOrder("Demo boundary: live ordering arrives in Phase 3", "blocked"),
    ],
    reply:
      "That's where this scripted chat stops: it can't place orders itself, so no order was placed and no payment was taken. Use the order preview at checkout — the backend only places an order with a fresh, one-time confirmation ID bound to this exact cart. You can track simulated orders after checkout.",
    cards: [{ type: "tracking-link", orderId: "TG-DEMO-2481", label: "View simulated order tracking" }],
    contextPatch: { pendingPreview: null, lastPreviewSignature: pending.signature },
    suggestions: ["Show my cart."],
  };
}

function handleCartReplaceDecision(norm, { context, profile }) {
  const pending = context.pendingCartReplace;
  const dish = DISHES_BY_ID[pending.dishId];
  const yes = /^(yes|yep|yeah|sure|ok|okay|start fresh|fresh cart|replace( it)?|go ahead|do it)\b/.test(norm);
  const no = /^(no|nope|keep|keep my cart|never ?mind|cancel)\b/.test(norm);

  if (no) {
    return {
      intent: "cart-replace",
      steps: [],
      reply: "Keeping your current cart as it is. Ask me for something else whenever you're ready.",
      cards: [],
      contextPatch: { pendingCartReplace: null },
      suggestions: ["Show my cart."],
    };
  }

  if (yes && dish) {
    if (violatesProfile(dish, context, profile)) {
      return {
        intent: "cart-replace",
        steps: [STEP.guardrailsConfirmation("Checking the dish against your diet and allergen list")],
        reply: `I can't add ${dish.name} — it conflicts with your dietary preference or allergen list. Your cart is unchanged.`,
        cards: [],
        contextPatch: { pendingCartReplace: null },
        suggestions: ["I want spicy vegetarian food under ₹300."],
      };
    }
    const restaurant = restaurantOf(dish);
    return {
      intent: "cart-replace",
      steps: [STEP.addToCart(`Starting a fresh cart with ${pending.qty} × ${dish.name}`)],
      actions: [{ type: "replaceCart", dishId: dish.id, qty: pending.qty, restaurantId: dish.restaurantId }],
      reply: `Fresh cart, sorted: ${pending.qty} × ${dish.name} (${formatINR(dish.price * pending.qty)}) from ${restaurant.name}. Your previous items are cleared.`,
      cards: [{ type: "cart" }],
      contextPatch: {
        pendingCartReplace: null,
        pendingPreview: null,
        lastDishId: dish.id,
        lastDishName: dish.name,
      },
      suggestions: [
        ...(dish.spice >= 3 ? [SWAP_SUGGESTION] : []),
        "Show my cart.",
        "Place the order.",
      ],
    };
  }

  return null;
}

/**
 * Builds the deterministic plan for one user message.
 *
 * @param {string} rawText
 * @param {{ cart: {restaurantId: string|null, items: Array<{dishId:string, qty:number}>}, profile?: object, context?: object }} args
 */
export function buildGeniePlan(rawText, { cart = { restaurantId: null, items: [] }, profile = {}, context } = {}) {
  const text = String(rawText ?? "").trim();
  const norm = normalize(text);
  const ctx = context ?? createInitialContext(profile);
  const safeCart = { restaurantId: cart?.restaurantId ?? null, items: cart?.items ?? [] };
  const state = { cart: safeCart, context: ctx, profile };

  if (!norm) {
    return {
      intent: "empty",
      steps: [],
      reply: "Tell me what you're craving and I'll take it from there.",
      cards: [],
      suggestions: STARTER_PROMPTS,
    };
  }

  // 1. Pending "start a fresh cart?" decision.
  if (ctx.pendingCartReplace) {
    const decision = handleCartReplaceDecision(norm, state);
    if (decision) return decision;
  }

  // 2. "Not yet" / "don't place it" — clears a pending preview without ordering.
  if (/\b(not yet|don'?t place|cancel this|cancel it|no thanks|wait)\b/.test(norm)) {
    return {
      intent: "decline",
      steps: [],
      reply: ctx.pendingPreview
        ? "No problem — nothing has been placed and that preview is cleared. Your cart is saved for whenever you're ready."
        : "Okay — nothing has been placed. Take your time.",
      cards: [],
      contextPatch: { pendingPreview: null },
      suggestions: ["Show my cart."],
    };
  }

  // 3. Allergen statements.
  const allergyIntent =
    /\b(allerg(?:y|ies|ic)|intolerant)\b/.test(norm) ||
    /\b(can(?:'|’)t|cannot|don'?t|do not)\s+(?:have|eat)\b/.test(norm) ||
    (extractAllergens(norm).length > 0 &&
      /\b(avoid|avoiding|without|skip|exclude|cut out|no|not)\b/.test(norm));
  if (allergyIntent) {
    return handleAllergens(norm, state);
  }

  // 4. Show cart (but not "clear cart").
  if (/\b(cart|basket)\b/.test(norm) && !/\b(clear|empty|remove)\b/.test(norm)) {
    return handleShowCart(state, { profile });
  }

  // 5. Swap / replace an item.
  if (/\b(swap|replace|switch|change)\b/.test(norm)) {
    return handleSwap(norm, state);
  }

  // 6. "Make it two."
  if (/\b(make (?:it|that)(?: two| 2)|make two|two of (?:those|that|them|it)|add (?:one|1) more|one more|another one|double (?:it|that|the))\b/.test(norm)) {
    return handleMakeItTwo(state);
  }

  // 7. Confirm / place order.
  const explicitConfirm =
    /\b(confirm(?: order)?|yes[,\s]+(?:place|order|do it|go ahead)|go ahead|place it|proceed|looks good)\b/.test(norm);
  const placeish =
    /\b(place|put through|complete)\b.*\border\b/.test(norm) ||
    /\border now\b/.test(norm) ||
    /\bcheckout\b/.test(norm) ||
    /\bplace (?:it|the order|my order)\b/.test(norm);
  if (explicitConfirm && ctx.pendingPreview && !placeish) {
    return handleConfirm(state);
  }
  if (placeish || explicitConfirm) {
    return handlePreview(state, {
      prefix:
        explicitConfirm && !placeish && !ctx.pendingPreview
          ? "Let's preview it first — nothing is placed until you confirm this summary."
          : "",
    });
  }

  // 8. Clear cart.
  if (/\b(clear|empty|remove everything|reset)\b.*\b(cart|basket)\b/.test(norm)) {
    return {
      intent: "clear-cart",
      steps: [STEP.viewCart("Clearing all items from your cart")],
      actions: [{ type: "clearCart" }],
      reply: "Cleared — your cart is empty again.",
      cards: [],
      contextPatch: { pendingPreview: null, pendingCartReplace: null },
      suggestions: STARTER_PROMPTS.slice(0, 2),
    };
  }

  // 9. Cancel order (nothing is ever placed in this demo, so just be honest).
  if (/\bcancel\b.*\border\b/.test(norm)) {
    return {
      intent: "cancel-order",
      steps: [STEP.viewCart("Checking for an order to cancel")],
      reply:
        "There's no order from this chat to cancel — nothing has been placed yet. In the full build, cancel_order will work on live orders; the sample tracking page shows how a cancelled order looks.",
      cards: [],
      suggestions: ["Show my cart."],
    };
  }

  // 10. Greeting / help / clarification.
  if (/^(hi|hello|hey|namaste|hola|good (?:morning|afternoon|evening))\b/.test(norm)) {
    return {
      intent: "greeting",
      steps: [],
      reply:
        "Hey — I'm Genie. Tell me what you're craving, any budget in mind, and anything you'd rather avoid. Not sure where to start? Pick one of these:",
      cards: [],
      suggestions: STARTER_PROMPTS,
    };
  }
  if (/\b(help|what can you do|how do you (?:work|help)|what do i (?:say|ask)|capabilities)\b/.test(norm)) {
    return {
      intent: "help",
      steps: [],
      reply: `I can search ${RESTAURANTS.length} real dataset kitchens by craving, cuisine, restaurant name, diet, spice and budget, add dishes to your cart, swap an item, show your cart, and prepare an order preview that waits for your explicit confirmation. This chat is scripted, so the four prompts below are the most reliable ways to see it work.`,
      cards: [],
      suggestions: STARTER_PROMPTS,
    };
  }
  if (/\b(hungry|what should i (?:eat|order)|what do you recommend|recommend something|surprise me|i don'?t know)\b/.test(norm)) {
    return {
      intent: "clarify",
      steps: [],
      reply:
        "I can work with that. Give me one detail to start — veg or non-veg, a rough budget, or how much spice you can handle?",
      cards: [],
      suggestions: STARTER_PROMPTS,
    };
  }

  // 11. Search / recommendation intents.
  const query = { ...parseSearchQuery(norm), norm };
  const hasSignal =
    query.foodTerms.length > 0 ||
    query.cuisines.length > 0 ||
    query.budget !== null ||
    query.jain ||
    query.explicitVeg ||
    query.explicitNonVeg ||
    query.wantsSpicy ||
    query.wantsMild ||
    query.restaurantResult !== null;

  if (hasSignal) {
    return handleSearch(query, state);
  }

  // 12. Honest fallback.
  return {
    intent: "fallback",
    steps: [],
    reply:
      "I'm a scripted demo for now, so I only handle a handful of things well — finding dishes, adding to your cart, swapping an item, previewing an order and showing how tracking works. Try one of these prompts:",
    cards: [],
    suggestions: STARTER_PROMPTS,
  };
}

export const GENIE_ENGINE_INFO = {
  mode: "scripted-demo",
  get restaurantsConsidered() {
    return RESTAURANTS.length;
  },
  get dishesConsidered() {
    return DISHES.length;
  },
  starterPrompts: STARTER_PROMPTS,
};

export { SPICE_LEVELS, DIET_LABELS };
