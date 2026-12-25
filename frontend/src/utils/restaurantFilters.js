/**
 * Pure discovery filtering / sorting for the dataset restaurants.
 *
 * Security note: restaurant `description` is untrusted dataset free text and is
 * deliberately NEVER part of the search index. Searching for text that only
 * appears in a description must not change results or behaviour.
 */
export const RATING_FILTER_OPTIONS = [
  { value: "any", label: "Any rating" },
  { value: "4.0", label: "4.0 and above" },
  { value: "4.3", label: "4.3 and above" },
  { value: "4.5", label: "4.5 and above" },
];

export const PRICE_FILTER_OPTIONS = [
  { value: "any", label: "Any price band" },
  { value: "1", label: "₹ · Budget" },
  { value: "2", label: "₹₹ · Mid-range" },
  { value: "3", label: "₹₹₹ · Premium" },
];

export const STATUS_FILTER_OPTIONS = [
  { value: "all", label: "Open or closed" },
  { value: "open", label: "Open now" },
  { value: "closed", label: "Closed now" },
];

export const SORT_OPTIONS = [
  { value: "recommended", label: "Sort: Recommended" },
  { value: "rating", label: "Sort: Rating, high to low" },
  { value: "price-low", label: "Sort: Price band, low to high" },
  { value: "price-high", label: "Sort: Price band, high to low" },
];

export function fold(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * Builds the searchable text per restaurant from trusted/structured fields:
 * restaurant name, city, cuisine(s) and its dish names. Descriptions (and any
 * other free text) are excluded on purpose.
 */
export function buildSearchIndex(restaurants, dishes) {
  const dishNamesByRestaurant = new Map();
  for (const dish of dishes) {
    const id = dish.restaurantId ?? dish.restaurant_id;
    if (!dishNamesByRestaurant.has(id)) dishNamesByRestaurant.set(id, []);
    dishNamesByRestaurant.get(id).push(dish.name);
  }
  const index = new Map();
  for (const restaurant of restaurants) {
    const fields = [
      restaurant.name,
      restaurant.city,
      restaurant.cuisine,
      ...(restaurant.cuisines ?? []),
      ...(dishNamesByRestaurant.get(restaurant.id) ?? []),
    ];
    index.set(restaurant.id, fold(fields.filter(Boolean).join(" ")));
  }
  return index;
}

export function hasActiveRestaurantFilters(filters = {}) {
  const { q = "", city = "all", cuisine = "all", minRating = "any", priceBand = "any", vegFriendly = false, status = "all", sort = "recommended" } = filters;
  return (
    String(q).trim() !== "" ||
    city !== "all" ||
    cuisine !== "all" ||
    minRating !== "any" ||
    priceBand !== "any" ||
    Boolean(vegFriendly) ||
    status !== "all" ||
    sort !== "recommended"
  );
}

/**
 * Filters and sorts restaurants. All filters combine with AND. Returns a new
 * array; input arrays are never mutated.
 */
export function filterRestaurants(restaurants, searchIndex, filters = {}) {
  const {
    q = "",
    city = "all",
    cuisine = "all",
    minRating = "any",
    priceBand = "any",
    vegFriendly = false,
    status = "all",
    sort = "recommended",
  } = filters;

  const tokens = fold(q).split(/\s+/).filter(Boolean);
  const minRatingNumber = Number(minRating);
  const priceBandNumber = Number(priceBand);

  const filtered = restaurants.filter((restaurant) => {
    if (city !== "all" && restaurant.city !== city) return false;
    if (
      cuisine !== "all" &&
      !(restaurant.cuisine === cuisine || (restaurant.cuisines ?? []).includes(cuisine))
    ) {
      return false;
    }
    if (minRating !== "any" && Number.isFinite(minRatingNumber) && restaurant.rating < minRatingNumber) {
      return false;
    }
    if (priceBand !== "any" && Number.isFinite(priceBandNumber) && restaurant.price_band !== priceBandNumber) {
      return false;
    }
    if (vegFriendly && !restaurant.isVegFriendly) return false;
    if (status === "open" && !restaurant.isOpen) return false;
    if (status === "closed" && restaurant.isOpen) return false;
    if (tokens.length > 0) {
      const haystack = searchIndex?.get?.(restaurant.id) ?? fold(`${restaurant.name} ${restaurant.city} ${restaurant.cuisine}`);
      if (!tokens.every((token) => haystack.includes(token))) return false;
    }
    return true;
  });

  const byName = (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  const sorted = [...filtered];
  sorted.sort((a, b) => {
    switch (sort) {
      case "rating":
        return b.rating - a.rating || byName(a, b);
      case "price-low":
        return a.price_band - b.price_band || b.rating - a.rating || byName(a, b);
      case "price-high":
        return b.price_band - a.price_band || b.rating - a.rating || byName(a, b);
      case "recommended":
      default:
        return Number(b.isOpen) - Number(a.isOpen) || b.rating - a.rating || byName(a, b);
    }
  });
  return sorted;
}
