import * as restaurantService from "../services/restaurantService.js";

export async function listRestaurants(req, res) {
  const filters = req.validated.query;
  restaurantService.assertValidFilters(filters);
  const result = await restaurantService.listRestaurants(req.app.locals.db, filters);
  res.json(result);
}

export async function getRestaurant(req, res) {
  const restaurant = await restaurantService.getRestaurant(req.app.locals.db, req.validated.params.id);
  res.json({ restaurant });
}

export async function getRestaurantMenu(req, res) {
  const result = await restaurantService.getRestaurantMenu(
    req.app.locals.db,
    req.validated.params.id,
    req.validated.query,
  );
  res.json(result);
}

export async function getDish(req, res) {
  const result = await restaurantService.getDish(req.app.locals.db, req.validated.params.id);
  res.json(result);
}

export async function listDishes(req, res) {
  const result = await restaurantService.listDishes(req.app.locals.db, req.validated.query);
  res.json(result);
}

export async function getCatalog(req, res) {
  const catalog = await restaurantService.getCatalog(req.app.locals.db);
  res.json(catalog);
}
