/**
 * Repeatable, validated import of the original competition dataset into
 * PostgreSQL. Source files in /data are read-only and never modified.
 * Duplicate (restaurant_id, name) dish pairs with unique IDs are all kept.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { slugify, restaurantSlug } from "../utils/slug.js";
import { ALLERGEN_KEYS } from "../utils/allergens.js";

const DEFAULT_DATA_DIR = fileURLToPath(new URL("../../../data/", import.meta.url));
const ALLOWED_VEG = new Set(["veg", "nonveg", "egg"]);
const ALLOWED_ALLERGENS = new Set(ALLERGEN_KEYS);

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function validateRestaurant(raw) {
  const errors = [];
  if (!raw || typeof raw !== "object") return ["record is not an object"];
  if (typeof raw.id !== "string" || !raw.id.trim()) errors.push("id");
  for (const key of ["name", "city", "cuisine", "description", "open_hours"]) {
    if (typeof raw[key] !== "string" || !raw[key].trim()) errors.push(key);
  }
  if (!isFiniteNumber(raw.lat) || raw.lat < -90 || raw.lat > 90) errors.push("lat");
  if (!isFiniteNumber(raw.lng) || raw.lng < -180 || raw.lng > 180) errors.push("lng");
  if (!isFiniteNumber(raw.rating) || raw.rating < 0 || raw.rating > 5) errors.push("rating");
  if (typeof raw.is_open !== "boolean") errors.push("is_open");
  if (![1, 2, 3].includes(raw.price_band)) errors.push("price_band");
  return errors;
}

function validateDish(raw) {
  const errors = [];
  if (!raw || typeof raw !== "object") return ["record is not an object"];
  if (typeof raw.id !== "string" || !raw.id.trim()) errors.push("id");
  if (typeof raw.restaurant_id !== "string" || !raw.restaurant_id.trim()) errors.push("restaurant_id");
  if (typeof raw.name !== "string" || !raw.name.trim()) errors.push("name");
  if (!ALLOWED_VEG.has(raw.veg_type)) errors.push("veg_type");
  if (typeof raw.jain_friendly !== "boolean") errors.push("jain_friendly");
  if (!Number.isInteger(raw.spice_level) || raw.spice_level < 0 || raw.spice_level > 5) errors.push("spice_level");
  if (!Array.isArray(raw.allergens) || raw.allergens.some((a) => !ALLOWED_ALLERGENS.has(a))) errors.push("allergens");
  if (!Number.isInteger(raw.price) || raw.price <= 0) errors.push("price");
  if (!Number.isInteger(raw.prep_minutes) || raw.prep_minutes <= 0) errors.push("prep_minutes");
  if (!isFiniteNumber(raw.rating) || raw.rating < 0 || raw.rating > 5) errors.push("rating");
  return errors;
}

async function readJson(file) {
  return JSON.parse(await fs.readFile(file, "utf8"));
}

/** Validates source files and returns the records that are safe to import. */
export function validateDataset(restaurantsRaw, dishesRaw) {
  const rejectedRestaurants = [];
  const rejectedDishes = [];
  const restaurants = [];
  const dishes = [];
  const restaurantIds = new Set();

  if (!Array.isArray(restaurantsRaw)) throw new Error("restaurants.json must contain an array");
  if (!Array.isArray(dishesRaw)) throw new Error("dishes.json must contain an array");

  const seenRestaurantIds = new Set();
  for (const raw of restaurantsRaw) {
    const errors = validateRestaurant(raw);
    if (seenRestaurantIds.has(raw?.id)) errors.push("duplicate id");
    if (errors.length > 0) {
      rejectedRestaurants.push({ id: raw?.id ?? null, errors });
      continue;
    }
    seenRestaurantIds.add(raw.id);
    restaurantIds.add(raw.id);
    restaurants.push({ ...raw, slug: restaurantSlug(raw.id, raw.name) });
  }

  const seenDishIds = new Set();
  for (const raw of dishesRaw) {
    const errors = validateDish(raw);
    if (seenDishIds.has(raw?.id)) errors.push("duplicate id");
    if (raw?.restaurant_id && !restaurantIds.has(raw.restaurant_id)) errors.push("unknown restaurant_id");
    if (errors.length > 0) {
      rejectedDishes.push({ id: raw?.id ?? null, errors });
      continue;
    }
    seenDishIds.add(raw.id);
    dishes.push(raw);
  }

  return { restaurants, dishes, rejectedRestaurants, rejectedDishes };
}

async function upsertRestaurants(db, restaurants) {
  for (const row of restaurants) {
    await db.query(
      `INSERT INTO restaurants
         (id, slug, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW())
       ON CONFLICT (id) DO UPDATE SET
         slug = EXCLUDED.slug, name = EXCLUDED.name, city = EXCLUDED.city,
         cuisine = EXCLUDED.cuisine, description = EXCLUDED.description,
         lat = EXCLUDED.lat, lng = EXCLUDED.lng, rating = EXCLUDED.rating,
         open_hours = EXCLUDED.open_hours, is_open = EXCLUDED.is_open,
         price_band = EXCLUDED.price_band, updated_at = NOW()`,
      [
        row.id,
        row.slug,
        row.name,
        row.city,
        row.cuisine,
        row.description,
        row.lat,
        row.lng,
        row.rating,
        row.open_hours,
        row.is_open,
        row.price_band,
      ],
    );
  }
}

async function upsertDishes(db, dishes) {
  const CHUNK_SIZE = 100;
  const COLUMNS = 10;
  for (let start = 0; start < dishes.length; start += CHUNK_SIZE) {
    const chunk = dishes.slice(start, start + CHUNK_SIZE);
    const values = [];
    const placeholders = chunk.map((row, index) => {
      const base = index * COLUMNS;
      values.push(
        row.id,
        row.restaurant_id,
        row.name,
        row.veg_type,
        row.jain_friendly,
        row.spice_level,
        row.allergens,
        row.price,
        row.prep_minutes,
        row.rating,
      );
      // 10 data columns + updated_at expression
      const params = [];
      for (let i = 1; i <= 10; i += 1) params.push(`$${base + i}`);
      return `(${params.join(",")},NOW())`;
    });
    await db.query(
      `INSERT INTO dishes
         (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating, updated_at)
       VALUES ${placeholders.join(",")}
       ON CONFLICT (id) DO UPDATE SET
         restaurant_id = EXCLUDED.restaurant_id, name = EXCLUDED.name,
         veg_type = EXCLUDED.veg_type, jain_friendly = EXCLUDED.jain_friendly,
         spice_level = EXCLUDED.spice_level, allergens = EXCLUDED.allergens,
         price = EXCLUDED.price, prep_minutes = EXCLUDED.prep_minutes,
         rating = EXCLUDED.rating, updated_at = NOW()`,
      values,
    );
  }
}

/**
 * Imports restaurants.json and dishes.json in one transaction.
 * Reports inserted, updated and rejected counts; verifies foreign keys after.
 */
export async function importDataset(db, { dataDir = DEFAULT_DATA_DIR } = {}) {
  const restaurantsRaw = await readJson(path.join(dataDir, "restaurants.json"));
  const dishesRaw = await readJson(path.join(dataDir, "dishes.json"));
  const { restaurants, dishes, rejectedRestaurants, rejectedDishes } = validateDataset(
    restaurantsRaw,
    dishesRaw,
  );

  const existingRestaurants = new Set(
    (await db.query("SELECT id FROM restaurants")).rows.map((row) => row.id),
  );
  const existingDishes = new Set((await db.query("SELECT id FROM dishes")).rows.map((row) => row.id));

  await db.transaction(async (tx) => {
    await upsertRestaurants(tx, restaurants);
    await upsertDishes(tx, dishes);
  });

  const insertedRestaurants = restaurants.filter((r) => !existingRestaurants.has(r.id)).length;
  const updatedRestaurants = restaurants.length - insertedRestaurants;
  const insertedDishes = dishes.filter((d) => !existingDishes.has(d.id)).length;
  const updatedDishes = dishes.length - insertedDishes;

  const orphanDishes = await db.query(
    "SELECT COUNT(*)::int AS count FROM dishes d LEFT JOIN restaurants r ON r.id = d.restaurant_id WHERE r.id IS NULL",
  );
  const totalRestaurants = await db.query("SELECT COUNT(*)::int AS count FROM restaurants");
  const totalDishes = await db.query("SELECT COUNT(*)::int AS count FROM dishes");

  return {
    restaurants: {
      source: restaurantsRaw.length,
      imported: restaurants.length,
      inserted: insertedRestaurants,
      updated: updatedRestaurants,
      rejected: rejectedRestaurants,
    },
    dishes: {
      source: dishesRaw.length,
      imported: dishes.length,
      inserted: insertedDishes,
      updated: updatedDishes,
      rejected: rejectedDishes,
    },
    verification: {
      restaurantsInDatabase: totalRestaurants.rows[0].count,
      dishesInDatabase: totalDishes.rows[0].count,
      orphanDishes: orphanDishes.rows[0].count,
      uniqueSlugs: new Set(restaurants.map((r) => r.slug)).size,
    },
  };
}

export { slugify };
