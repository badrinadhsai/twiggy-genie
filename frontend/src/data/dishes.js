/**
 * Static dataset view used by unit tests and data-integrity checks.
 * Runtime code reads dishes from the backend API (CatalogContext / menus).
 */
import { RAW_DISHES } from "./dataset";
import { baseDishName, dishImage, normalizeDish } from "../utils/catalogNormalize";

export { baseDishName, dishImage, normalizeDish };

export const DISHES = RAW_DISHES.map((raw) => normalizeDish(raw));

export const DISHES_BY_ID = Object.fromEntries(DISHES.map((dish) => [dish.id, dish]));

const DISHES_BY_RESTAURANT = (() => {
  const map = new Map();
  for (const dish of DISHES) {
    if (!map.has(dish.restaurantId)) map.set(dish.restaurantId, []);
    map.get(dish.restaurantId).push(dish);
  }
  return map;
})();

export function getDishesByRestaurant(restaurantId) {
  return DISHES_BY_RESTAURANT.get(restaurantId) ?? [];
}

export function getDishById(id) {
  return DISHES_BY_ID[id] ?? null;
}
