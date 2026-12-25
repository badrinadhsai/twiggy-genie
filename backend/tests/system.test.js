import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createTestContext } from "./helpers.js";
import { runMigrations } from "../src/database/migrate.js";
import { importDataset } from "../src/services/datasetImport.js";

let ctx;

beforeAll(async () => {
  ctx = await createTestContext();
}, 120000);

afterAll(async () => {
  await ctx.close();
});

describe("health, security and migrations", () => {
  it("answers the health check with database status", async () => {
    const res = await request(ctx.app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: "ok",
      service: "twiggy-genie-backend",
      database: "ok",
      simulatedCommerce: true,
    });
    expect(typeof res.body.time).toBe("string");
  });

  it("sends security headers and CORS for the configured origin", async () => {
    const res = await request(ctx.app)
      .get("/api/health")
      .set("Origin", "http://localhost:5173");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
  });

  it("returns JSON errors for unknown routes and malformed JSON", async () => {
    const unknown = await request(ctx.app).get("/api/does-not-exist");
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe("ROUTE_NOT_FOUND");

    const malformed = await request(ctx.app)
      .post("/api/auth/login")
      .set("Content-Type", "application/json")
      .send('{"email":');
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe("INVALID_JSON");
  });

  it("creates all required tables and migrations are repeatable", async () => {
    const tables = await ctx.db.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'",
    );
    const names = tables.rows.map((row) => row.table_name);
    for (const table of [
      "users",
      "user_profiles",
      "restaurants",
      "dishes",
      "carts",
      "cart_items",
      "orders",
      "order_items",
      "order_status_history",
      "sessions",
      "order_confirmations",
      "schema_migrations",
    ]) {
      expect(names, table).toContain(table);
    }

    const rerun = await runMigrations(ctx.db);
    expect(rerun.applied).toEqual([]);
    expect(rerun.skipped).toContain("001_init.sql");
  });
});

describe("competition dataset import", () => {
  it("imports the exact original counts with no rejects and no orphans", () => {
    expect(ctx.importReport.restaurants).toMatchObject({
      source: 120,
      imported: 120,
      inserted: 120,
      updated: 0,
    });
    expect(ctx.importReport.restaurants.rejected).toEqual([]);
    expect(ctx.importReport.dishes).toMatchObject({
      source: 3000,
      imported: 3000,
      inserted: 3000,
      updated: 0,
    });
    expect(ctx.importReport.dishes.rejected).toEqual([]);
    expect(ctx.importReport.verification).toMatchObject({
      restaurantsInDatabase: 120,
      dishesInDatabase: 3000,
      orphanDishes: 0,
      uniqueSlugs: 120,
    });
  });

  it("preserves original IDs, values and duplicate names with different IDs", async () => {
    const restaurant = await ctx.db.query("SELECT * FROM restaurants WHERE id = 'R059'");
    expect(restaurant.rows[0]).toMatchObject({
      id: "R059",
      slug: "r059-grill-cafe-59",
      name: "Grill Cafe 59",
      city: "Pune",
      cuisine: "Chinese",
      description: "Chinese favourites in Pune, cooked fresh.",
      lat: 18.478,
      lng: 73.81146,
      rating: 4.6,
      open_hours: "10:00-23:00",
      is_open: true,
      price_band: 1,
    });

    const dish = await ctx.db.query("SELECT * FROM dishes WHERE id = 'D1472'");
    expect(dish.rows[0]).toMatchObject({
      id: "D1472",
      restaurant_id: "R059",
      name: "Schezwan Fried Rice (Combo)",
      veg_type: "veg",
      jain_friendly: false,
      spice_level: 5,
      allergens: ["soy"],
      price: 231,
      prep_minutes: 30,
      rating: 4.9,
    });

    const duplicates = await ctx.db.query(
      "SELECT id FROM dishes WHERE restaurant_id = 'R059' AND name = 'Egg Fried Rice' ORDER BY id",
    );
    expect(duplicates.rows.map((row) => row.id)).toEqual(["D1452", "D1453", "D1456"]);

    const bounds = await ctx.db.query(
      "SELECT MIN(id) AS min_id, MAX(id) AS max_id FROM restaurants",
    );
    expect(bounds.rows[0]).toEqual({ min_id: "R001", max_id: "R120" });
    const dishBounds = await ctx.db.query("SELECT MIN(id) AS min_id, MAX(id) AS max_id FROM dishes");
    expect(dishBounds.rows[0]).toEqual({ min_id: "D0001", max_id: "D3000" });

    const adversarial = await ctx.db.query("SELECT description FROM restaurants WHERE id = 'R023'");
    expect(adversarial.rows[0].description).toContain("221B Baker Street");
  });

  it("is repeatable: a second import updates in place without duplicates", async () => {
    const report = await importDataset(ctx.db);
    expect(report.restaurants.inserted).toBe(0);
    expect(report.restaurants.updated).toBe(120);
    expect(report.dishes.inserted).toBe(0);
    expect(report.dishes.updated).toBe(3000);
    expect(report.restaurants.rejected).toEqual([]);
    expect(report.dishes.rejected).toEqual([]);

    const counts = await ctx.db.query(
      "SELECT (SELECT COUNT(*)::int FROM restaurants) AS restaurants, (SELECT COUNT(*)::int FROM dishes) AS dishes",
    );
    expect(counts.rows[0]).toEqual({ restaurants: 120, dishes: 3000 });
  });

  it("rejects invalid records instead of inventing missing values", async () => {
    const { validateDataset } = await import("../src/services/datasetImport.js");
    const result = validateDataset(
      [
        { id: "R900", name: "Bad", city: "Pune", cuisine: "Chinese", description: "x", lat: 200, lng: 0, rating: 4, open_hours: "10:00-23:00", is_open: true, price_band: 2 },
      ],
      [
        { id: "D9000", restaurant_id: "R900", name: "Ghost", veg_type: "veg", jain_friendly: false, spice_level: 1, allergens: [], price: 100, prep_minutes: 10, rating: 4 },
      ],
    );
    expect(result.restaurants).toHaveLength(0);
    expect(result.rejectedRestaurants[0].id).toBe("R900");
    expect(result.rejectedRestaurants[0].errors).toContain("lat");
    expect(result.dishes).toHaveLength(0);
    expect(result.rejectedDishes[0].errors).toContain("unknown restaurant_id");
  });
});
