/** M2: restaurants, menus, dishes and discovery over real database records. */
import { notFound, badRequest } from "../utils/errors.js";
import { toDish, toRestaurant } from "../utils/serializers.js";

const RESTAURANT_SELECT = `
  SELECT r.*,
    COUNT(d.id)::int AS dish_count,
    COALESCE(MIN(d.price), 0)::int AS min_dish_price,
    COALESCE(MAX(d.price), 0)::int AS max_dish_price,
    COALESCE(SUM(CASE WHEN d.veg_type = 'veg' THEN 1 ELSE 0 END), 0)::int AS veg_count,
    COALESCE(SUM(CASE WHEN d.veg_type = 'nonveg' THEN 1 ELSE 0 END), 0)::int AS non_veg_count,
    COALESCE(SUM(CASE WHEN d.veg_type = 'egg' THEN 1 ELSE 0 END), 0)::int AS egg_count,
    COALESCE(SUM(CASE WHEN d.jain_friendly THEN 1 ELSE 0 END), 0)::int AS jain_count
  FROM restaurants r
  LEFT JOIN dishes d ON d.restaurant_id = r.id
`;

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, "\\$&");
}

function buildFilters(filters) {
  const where = [];
  const having = [];
  const params = [];
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };

  const q = String(filters.q ?? "").trim();
  if (q) {
    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
    for (const token of tokens) {
      const p = add(`%${escapeLike(token)}%`);
      where.push(`(
        r.name ILIKE ${p} ESCAPE '\\'
        OR r.city ILIKE ${p} ESCAPE '\\'
        OR r.cuisine ILIKE ${p} ESCAPE '\\'
        OR EXISTS (
          SELECT 1 FROM dishes dx
          WHERE dx.restaurant_id = r.id AND dx.name ILIKE ${p} ESCAPE '\\'
        )
      )`);
    }
  }
  if (filters.city) where.push(`r.city = ${add(filters.city)}`);
  if (filters.cuisine) where.push(`r.cuisine = ${add(filters.cuisine)}`);
  if (filters.status === "open") where.push("r.is_open = TRUE");
  if (filters.status === "closed") where.push("r.is_open = FALSE");
  if (filters.minRating !== undefined) where.push(`r.rating >= ${add(filters.minRating)}`);
  if (filters.priceBand !== undefined) where.push(`r.price_band = ${add(filters.priceBand)}`);

  const vegExpr = "SUM(CASE WHEN d.veg_type = 'veg' THEN 1 ELSE 0 END)";
  if (filters.vegFriendly === true) {
    having.push(`COUNT(d.id) > 0 AND (${vegExpr}) * 2 >= COUNT(d.id)`);
  }
  if (filters.minPrice !== undefined) {
    having.push(`SUM(CASE WHEN d.price >= ${add(filters.minPrice)} THEN 1 ELSE 0 END) > 0`);
  }
  if (filters.maxPrice !== undefined) {
    having.push(`SUM(CASE WHEN d.price <= ${add(filters.maxPrice)} THEN 1 ELSE 0 END) > 0`);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const havingSql = having.length > 0 ? `HAVING ${having.join(" AND ")}` : "";
  return { whereSql, havingSql, params };
}

function orderBySql(sort) {
  switch (sort) {
    case "rating":
      return "ORDER BY r.rating DESC, r.name ASC, r.id ASC";
    case "price-low":
      return "ORDER BY r.price_band ASC, r.rating DESC, r.name ASC, r.id ASC";
    case "price-high":
      return "ORDER BY r.price_band DESC, r.rating DESC, r.name ASC, r.id ASC";
    case "name":
      return "ORDER BY r.name ASC, r.id ASC";
    case "recommended":
    default:
      return "ORDER BY r.is_open DESC, r.rating DESC, r.name ASC, r.id ASC";
  }
}

function normalizePagination(query) {
  const page = Math.max(1, IntegerOr(query.page, 1));
  const limit = Math.min(100, Math.max(1, IntegerOr(query.limit, 20)));
  return { page, limit, offset: (page - 1) * limit };
}

function IntegerOr(value, fallback) {
  const num = Number(value);
  return Number.isInteger(num) ? num : fallback;
}

export async function listRestaurants(db, filters = {}) {
  const { whereSql, havingSql, params } = buildFilters(filters);
  const { page, limit, offset } = normalizePagination(filters);

  const countResult = await db.query(
    `SELECT COUNT(*)::int AS total FROM (
       SELECT r.id FROM restaurants r
       LEFT JOIN dishes d ON d.restaurant_id = r.id
       ${whereSql}
       GROUP BY r.id
       ${havingSql}
     ) AS filtered`,
    params,
  );
  const total = countResult.rows[0]?.total ?? 0;

  const limitParam = params.length + 1;
  const offsetParam = params.length + 2;
  const rows = await db.query(
    `${RESTAURANT_SELECT}
     ${whereSql}
     GROUP BY r.id
     ${havingSql}
     ${orderBySql(filters.sort)}
     LIMIT $${limitParam} OFFSET $${offsetParam}`,
    [...params, limit, offset],
  );

  const facets = await db.query(
    `SELECT DISTINCT city FROM restaurants ORDER BY city ASC`,
  );
  const cuisines = await db.query(
    `SELECT DISTINCT cuisine FROM restaurants ORDER BY cuisine ASC`,
  );

  return {
    data: rows.rows.map(toRestaurant),
    pagination: {
      page,
      limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / limit),
    },
    facets: {
      cities: facets.rows.map((row) => row.city),
      cuisines: cuisines.rows.map((row) => row.cuisine),
    },
  };
}

async function findRestaurantRow(db, idOrSlug) {
  const key = String(idOrSlug ?? "").trim();
  if (!key) return null;
  const result = await db.query(
    `${RESTAURANT_SELECT}
     WHERE r.id = $1 OR r.slug = $2
     GROUP BY r.id`,
    [key.toUpperCase(), key.toLowerCase()],
  );
  return result.rows[0] ?? null;
}

export async function getRestaurant(db, idOrSlug) {
  const row = await findRestaurantRow(db, idOrSlug);
  if (!row) throw notFound("RESTAURANT_NOT_FOUND", "Restaurant not found.");
  return toRestaurant(row);
}

export async function getRestaurantMenu(db, idOrSlug, filters = {}) {
  const row = await findRestaurantRow(db, idOrSlug);
  if (!row) throw notFound("RESTAURANT_NOT_FOUND", "Restaurant not found.");
  const conditions = ["restaurant_id = $1"];
  const params = [row.id];
  if (filters.vegType) {
    params.push(filters.vegType);
    conditions.push(`veg_type = $${params.length}`);
  }
  if (filters.jainFriendly === true) conditions.push("jain_friendly = TRUE");
  if (filters.maxPrice !== undefined) {
    params.push(filters.maxPrice);
    conditions.push(`price <= $${params.length}`);
  }
  if (filters.minPrice !== undefined) {
    params.push(filters.minPrice);
    conditions.push(`price >= $${params.length}`);
  }
  const dishes = await db.query(
    `SELECT * FROM dishes WHERE ${conditions.join(" AND ")} ORDER BY id ASC`,
    params,
  );
  return {
    restaurant: toRestaurant(row),
    dishes: dishes.rows.map(toDish),
    // The dataset has no dish categories; none are invented here.
    categories: [],
  };
}

export async function getDish(db, dishId) {
  const dishResult = await db.query("SELECT * FROM dishes WHERE id = $1", [String(dishId)]);
  if (dishResult.rows.length === 0) throw notFound("DISH_NOT_FOUND", "Dish not found.");
  const dish = toDish(dishResult.rows[0]);
  const restaurant = await getRestaurant(db, dish.restaurantId);
  return { dish, restaurant };
}

/** Extra endpoint used by home discovery and the scripted Genie demo. */
export async function listDishes(db, filters = {}) {
  const { page, limit, offset } = normalizePagination(filters);
  const where = [];
  const params = [];
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  const q = String(filters.q ?? "").trim();
  if (q) {
    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
    for (const token of tokens) {
      const p = add(`%${escapeLike(token)}%`);
      where.push(`(d.name ILIKE ${p} ESCAPE '\\' OR r.cuisine ILIKE ${p} ESCAPE '\\' OR r.name ILIKE ${p} ESCAPE '\\')`);
    }
  }
  if (filters.vegType) where.push(`d.veg_type = ${add(filters.vegType)}`);
  if (filters.vegFriendlyOnly === true) where.push("d.veg_type = 'veg'");
  if (filters.jainFriendly === true) where.push("d.jain_friendly = TRUE");
  if (filters.maxPrice !== undefined) where.push(`d.price <= ${add(filters.maxPrice)}`);
  if (filters.minRating !== undefined) where.push(`d.rating >= ${add(filters.minRating)}`);
  if (filters.openOnly === true) where.push("r.is_open = TRUE");
  if (filters.allergenFree) where.push(`NOT (${add(filters.allergenFree)} = ANY(d.allergens))`);
  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

  let orderSql = "ORDER BY d.rating DESC, d.id ASC";
  if (filters.sort === "price-low") orderSql = "ORDER BY d.price ASC, d.rating DESC, d.id ASC";
  if (filters.sort === "price-high") orderSql = "ORDER BY d.price DESC, d.rating DESC, d.id ASC";
  if (filters.sort === "spice") orderSql = "ORDER BY d.spice_level DESC, d.rating DESC, d.id ASC";

  const count = await db.query(
    `SELECT COUNT(*)::int AS total FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id ${whereSql}`,
    params,
  );
  const rows = await db.query(
    `SELECT d.* FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
     ${whereSql} ${orderSql} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset],
  );
  const total = count.rows[0]?.total ?? 0;
  return {
    data: rows.rows.map(toDish),
    pagination: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) },
  };
}

/** Full catalogue snapshot for the scripted Genie chat demo. */
export async function getCatalog(db) {
  const restaurants = await db.query(
    `${RESTAURANT_SELECT} GROUP BY r.id ORDER BY r.id ASC`,
  );
  const dishes = await db.query("SELECT * FROM dishes ORDER BY id ASC");
  const cities = await db.query("SELECT DISTINCT city FROM restaurants ORDER BY city ASC");
  const cuisines = await db.query("SELECT DISTINCT cuisine FROM restaurants ORDER BY cuisine ASC");
  return {
    restaurants: restaurants.rows.map(toRestaurant),
    dishes: dishes.rows.map(toDish),
    cities: cities.rows.map((row) => row.city),
    cuisines: cuisines.rows.map((row) => row.cuisine),
  };
}

export function assertValidFilters(filters) {
  if (filters.minPrice !== undefined && filters.maxPrice !== undefined && filters.minPrice > filters.maxPrice) {
    throw badRequest("VALIDATION_ERROR", "minPrice cannot be greater than maxPrice.");
  }
}
