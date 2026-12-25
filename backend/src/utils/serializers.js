/** Maps database rows to stable camelCase API shapes while keeping raw fields. */

export function formatOpenHours(openHours) {
  const raw = String(openHours ?? "").trim();
  const match = raw.match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
  if (!match) return raw;
  return `${match[1]} – ${match[2]}`;
}

export function toRestaurant(row) {
  const dishCount = Number(row.dish_count ?? 0);
  const vegCount = Number(row.veg_count ?? 0);
  const rating = Number(row.rating);
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    description: row.description,
    lat: Number(row.lat),
    lng: Number(row.lng),
    rating,
    open_hours: row.open_hours,
    is_open: row.is_open,
    price_band: Number(row.price_band),
    // Direct aliases
    isOpen: row.is_open,
    hours: formatOpenHours(row.open_hours),
    priceRange: Number(row.price_band),
    cuisines: [row.cuisine],
    // Derived from dishes (documented, truthful)
    dishCount,
    minDishPrice: Number(row.min_dish_price ?? 0),
    maxDishPrice: Number(row.max_dish_price ?? 0),
    vegCount,
    nonVegCount: Number(row.non_veg_count ?? 0),
    eggCount: Number(row.egg_count ?? 0),
    jainCount: Number(row.jain_count ?? 0),
    vegShare: dishCount > 0 ? vegCount / dishCount : 0,
    isVegFriendly: dishCount > 0 && vegCount * 2 >= dishCount,
    isPureVeg: dishCount > 0 && vegCount === dishCount,
    hasJainOptions: Number(row.jain_count ?? 0) > 0,
  };
}

export function toDish(row) {
  return {
    id: row.id,
    restaurant_id: row.restaurant_id,
    name: row.name,
    veg_type: row.veg_type,
    jain_friendly: row.jain_friendly,
    spice_level: Number(row.spice_level),
    // Keep malformed/missing allergen data visible so guardrails can fail closed.
    allergens: Array.isArray(row.allergens) ? row.allergens : (row.allergens ?? null),
    price: Number(row.price),
    prep_minutes: Number(row.prep_minutes),
    rating: Number(row.rating),
    // Direct aliases used by the React app
    restaurantId: row.restaurant_id,
    vegType: row.veg_type,
    diet: row.veg_type,
    jainFriendly: row.jain_friendly,
    spice: Number(row.spice_level),
    prepMinutes: Number(row.prep_minutes),
  };
}

export function toProfile(row, email) {
  return {
    userId: Number(row.user_id),
    name: row.name,
    email,
    city: row.city,
    address: row.address,
    diet: row.diet,
    allergens: Array.isArray(row.allergens) ? row.allergens : [],
    budget: Number(row.budget),
    updatedAt: row.updated_at,
  };
}

export function toCartItem(row) {
  const dish = row.dish ?? toDish(row);
  return {
    itemId: Number(row.id),
    dishId: row.dish_id ?? dish.id,
    qty: Number(row.quantity),
    quantity: Number(row.quantity),
    dish,
    lineTotal: Number(dish.price) * Number(row.quantity),
  };
}

export function toOrderItem(row) {
  return {
    id: Number(row.id),
    dishId: row.dish_id,
    name: row.dish_name,
    dish_name: row.dish_name,
    unitPrice: Number(row.unit_price),
    unit_price: Number(row.unit_price),
    quantity: Number(row.quantity),
    lineTotal: Number(row.line_total),
    vegType: row.veg_type,
    jainFriendly: row.jain_friendly,
    allergens: Array.isArray(row.allergens) ? row.allergens : [],
  };
}

export function toOrder(orderRow, items = [], history = []) {
  return {
    id: orderRow.id,
    userId: Number(orderRow.user_id),
    restaurantId: orderRow.restaurant_id,
    restaurant: orderRow.restaurant_name
      ? {
          id: orderRow.restaurant_id,
          name: orderRow.restaurant_name,
          city: orderRow.restaurant_city,
          cuisine: orderRow.restaurant_cuisine,
          slug: orderRow.restaurant_slug,
        }
      : null,
    status: orderRow.status,
    subtotal: Number(orderRow.subtotal),
    deliveryFee: Number(orderRow.delivery_fee),
    taxes: Number(orderRow.taxes),
    total: Number(orderRow.total),
    etaMinutes: orderRow.eta_minutes === null ? null : Number(orderRow.eta_minutes),
    travelMinutes: orderRow.travel_minutes === null ? null : Number(orderRow.travel_minutes),
    distanceKm: orderRow.distance_km === null ? null : Number(orderRow.distance_km),
    deliveryAddress: orderRow.delivery_address,
    simulated: orderRow.simulated,
    placedAt: orderRow.placed_at,
    deliveredAt: orderRow.delivered_at,
    cancelledAt: orderRow.cancelled_at,
    createdAt: orderRow.created_at,
    updatedAt: orderRow.updated_at,
    items: items.map(toOrderItem),
    statusHistory: history.map((row) => ({
      status: row.status,
      note: row.note,
      actor: row.actor,
      at: row.created_at,
    })),
  };
}
