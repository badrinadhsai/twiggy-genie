import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "../services/api";
import {
  DISHES,
  DISHES_BY_ID,
  DISHES_BY_RESTAURANT,
  RESTAURANTS,
  RESTAURANTS_BY_ID,
  RESTAURANTS_BY_SLUG,
  RESTAURANT_CITIES,
  RESTAURANT_CUISINES,
  hydrateCatalog,
} from "../services/catalogStore";

const CatalogContext = createContext(null);

/**
 * Loads the full catalogue snapshot (120 restaurants + 3,000 dishes) from
 * GET /api/catalog once for the home page, the Genie page and shared dish
 * lookups. Discovery and menu pages use their own dedicated endpoints
 * with pagination/filtering on the server.
 */
export function CatalogProvider({ children }) {
  const [status, setStatus] = useState(() => (RESTAURANTS.length > 0 ? "ready" : "loading"));
  const [error, setError] = useState(null);
  const [version, setVersion] = useState(0);

  const load = useCallback(async () => {
    setStatus("loading");
    setError(null);
    try {
      const payload = await api.getCatalog();
      hydrateCatalog({ restaurants: payload.restaurants ?? [], dishes: payload.dishes ?? [] });
      setVersion((value) => value + 1);
      setStatus("ready");
    } catch (err) {
      setError(err);
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    if (RESTAURANTS.length === 0) load();
  }, [load]);

  const value = useMemo(
    () => ({
      status,
      error,
      reload: load,
      version,
      restaurants: RESTAURANTS,
      restaurantsById: RESTAURANTS_BY_ID,
      restaurantsBySlug: RESTAURANTS_BY_SLUG,
      dishes: DISHES,
      dishesById: DISHES_BY_ID,
      dishesByRestaurant: DISHES_BY_RESTAURANT,
      cities: RESTAURANT_CITIES,
      cuisines: RESTAURANT_CUISINES,
    }),
    [status, error, load, version],
  );

  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
}

export function useCatalog() {
  const context = useContext(CatalogContext);
  if (!context) throw new Error("useCatalog must be used inside a CatalogProvider");
  return context;
}
