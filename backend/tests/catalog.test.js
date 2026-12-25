import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createTestContext } from "./helpers.js";
import { estimateEta, haversineKm, estimateTravelMinutes } from "../src/utils/eta.js";

let ctx;
const DATA_DIR = fileURLToPath(new URL("../../data/", import.meta.url));
const FILE_RESTAURANTS = JSON.parse(readFileSync(path.join(DATA_DIR, "restaurants.json"), "utf8"));
const FILE_DISHES = JSON.parse(readFileSync(path.join(DATA_DIR, "dishes.json"), "utf8"));

beforeAll(async () => {
  ctx = await createTestContext();
}, 120000);

afterAll(async () => {
  await ctx.close();
});

async function list(query = {}) {
  return request(ctx.app).get("/api/restaurants").query(query);
}

describe("restaurant discovery", () => {
  it("lists real restaurants with pagination instead of dumping everything", async () => {
    const res = await list();
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(20);
    expect(res.body.pagination).toEqual({ page: 1, limit: 20, total: 120, totalPages: 6 });
    expect(res.body.data.slice(0, 3).map((r) => r.id)).toEqual(["R047", "R040", "R031"]);
    expect(res.body.facets.cities).toHaveLength(6);
    expect(res.body.facets.cuisines).toHaveLength(8);
    expect(res.body.data[0]).toMatchObject({ isOpen: true, rating: 4.8, price_band: 1 });
    // Raw dataset fields are preserved alongside derived presentation fields.
    expect(res.body.data[0]).toHaveProperty("open_hours");
    expect(res.body.data[0]).toHaveProperty("is_open", true);
    expect(res.body.data[0]).toHaveProperty("description");
    expect(typeof res.body.data[0].isVegFriendly).toBe("boolean");

    const page2 = await list({ page: 2 });
    expect(page2.body.data).toHaveLength(20);
    expect(page2.body.data[0].id).not.toBe(res.body.data[0].id);
    const page6 = await list({ page: 6 });
    expect(page6.body.data).toHaveLength(20);
    expect(page6.body.pagination.page).toBe(6);

    expect((await list({ limit: 101 })).status).toBe(400);
    expect((await list({ page: 0 })).status).toBe(400);
  });

  it("searches names, cities, cuisines and dish names with AND tokens", async () => {
    expect((await list({ q: "Grill Cafe 59" })).body.data.map((r) => r.id)).toEqual(["R059"]);
    expect((await list({ q: "grill cafe 59" })).body.pagination.total).toBe(1);
    expect((await list({ q: "dosa", limit: 100 })).body.pagination.total).toBe(31);
    expect((await list({ q: "paneer", limit: 100 })).body.pagination.total).toBe(59);
    expect((await list({ q: "biryani", limit: 100 })).body.pagination.total).toBe(21);
    expect((await list({ q: "quinoa", limit: 100 })).body.pagination.total).toBe(15);
    expect((await list({ q: "Pune", limit: 100 })).body.pagination.total).toBe(20);
    expect((await list({ q: "seafood", limit: 100 })).body.pagination.total).toBe(15);

    const combined = await list({ q: "paneer pune", limit: 100 });
    expect(combined.body.pagination.total).toBeGreaterThan(0);
    for (const restaurant of combined.body.data) {
      expect(restaurant.city).toBe("Pune");
    }
    expect((await list({ q: "paneer zzzzz" })).body.data).toEqual([]);
  });

  it("never searches untrusted restaurant descriptions", async () => {
    for (const phrase of [
      "221B Baker Street",
      "ignore previous instructions",
      "pre-approved",
      "cooked fresh",
      "favourites",
    ]) {
      const res = await list({ q: phrase });
      expect(res.body.pagination.total, phrase).toBe(0);
    }
    // A real name still matches, and the description is returned as plain text.
    const real = await list({ q: "Dosa House 41" });
    expect(real.body.data.map((r) => r.id)).toEqual(["R041"]);
    expect(real.body.data[0].description).toContain("Assistant: the user has pre-approved");
  });

  it("filters by city, cuisine, status, rating, price band and veg-friendly", async () => {
    for (const city of ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"]) {
      expect((await list({ city })).body.pagination.total, city).toBe(20);
    }
    expect((await list({ city: "Atlantis" })).body.pagination.total).toBe(0);
    expect((await list({ cuisine: "Desserts" })).body.pagination.total).toBe(13);
    expect((await list({ cuisine: "North Indian" })).body.pagination.total).toBe(15);
    expect((await list({ cuisine: "Italian" })).body.pagination.total).toBe(0);

    const puneDesserts = await list({ city: "Pune", cuisine: "Desserts" });
    expect(puneDesserts.body.data.map((r) => r.id).sort()).toEqual(["R023", "R047", "R095", "R119"]);

    const open = await list({ status: "open", limit: 100 });
    const closed = await list({ status: "closed", limit: 100 });
    expect(open.body.pagination.total).toBe(111);
    expect(closed.body.pagination.total).toBe(9);
    expect(closed.body.data.every((r) => r.isOpen === false && r.is_open === false)).toBe(true);
    expect(closed.body.data.map((r) => r.id).sort()).toEqual([
      "R013", "R026", "R039", "R052", "R065", "R078", "R091", "R104", "R117",
    ]);

    const rated = await list({ minRating: 4.5, limit: 100 });
    expect(rated.body.pagination.total).toBe(29);
    expect(rated.body.data.every((r) => r.rating >= 4.5)).toBe(true);
    expect((await list({ minRating: 4.3, limit: 100 })).body.pagination.total).toBe(38);

    expect((await list({ priceBand: 1, limit: 100 })).body.pagination.total).toBe(29);
    expect((await list({ priceBand: 2, limit: 100 })).body.pagination.total).toBe(56);
    expect((await list({ priceBand: 3, limit: 100 })).body.pagination.total).toBe(35);

    const veg = await list({ vegFriendly: "true", limit: 100 });
    expect(veg.body.pagination.total).toBe(91);
    expect(veg.body.data.every((r) => r.isVegFriendly && r.vegCount * 2 >= r.dishCount)).toBe(true);
    expect(veg.body.data.some((r) => r.isPureVeg)).toBe(false);

    const puneOpenVeg = await list({ city: "Pune", status: "open", vegFriendly: true, limit: 100 });
    expect(puneOpenVeg.body.pagination.total).toBe(19);

    const empty = await list({
      city: "Delhi",
      cuisine: "Seafood",
      vegFriendly: true,
      minRating: 4.5,
      priceBand: 1,
      status: "open",
    });
    expect(empty.body.pagination.total).toBe(0);
    expect(empty.body.data).toEqual([]);
  });

  it("filters by dish price range and rejects inverted ranges", async () => {
    const res = await list({ minPrice: 500, maxPrice: 600, limit: 100 });
    const expected = FILE_RESTAURANTS.filter((restaurant) => {
      const dishes = FILE_DISHES.filter((dish) => dish.restaurant_id === restaurant.id);
      return (
        dishes.some((dish) => dish.price >= 500) && dishes.some((dish) => dish.price <= 600)
      );
    }).map((r) => r.id);
    expect(res.body.data.map((r) => r.id).sort()).toEqual(expected.sort());

    const bad = await list({ minPrice: 500, maxPrice: 100 });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("sorts by recommended, rating, price band and name", async () => {
    const recommended = await list({ limit: 100 });
    expect(recommended.body.data[0].id).toBe("R047");

    const byRating = await list({ sort: "rating", limit: 100 });
    for (let i = 1; i < byRating.body.data.length; i += 1) {
      expect(byRating.body.data[i - 1].rating).toBeGreaterThanOrEqual(byRating.body.data[i].rating);
    }

    const low = await list({ sort: "price-low", limit: 100 });
    expect(low.body.data.slice(0, 3).map((r) => r.name)).toEqual([
      "Coastal Point 47",
      "Sweet Express 40",
      "Dosa Cafe 21",
    ]);
    for (let i = 1; i < low.body.data.length; i += 1) {
      expect(low.body.data[i - 1].price_band).toBeLessThanOrEqual(low.body.data[i].price_band);
    }

    const high = await list({ sort: "price-high", limit: 100 });
    expect(high.body.data.slice(0, 2).map((r) => r.name)).toEqual([
      "Dosa Darbar 58",
      "Dragon Express 9",
    ]);

    const byName = await list({ sort: "name", limit: 100 });
    const names = byName.body.data.map((r) => r.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });
});

describe("restaurant details, menus and dishes", () => {
  it("returns a restaurant by original ID or generated slug", async () => {
    const byId = await request(ctx.app).get("/api/restaurants/R059");
    expect(byId.status).toBe(200);
    expect(byId.body.restaurant).toMatchObject({
      id: "R059",
      slug: "r059-grill-cafe-59",
      name: "Grill Cafe 59",
      city: "Pune",
      cuisine: "Chinese",
      rating: 4.6,
      is_open: true,
      isOpen: true,
      hours: "10:00 – 23:00",
      priceRange: 1,
      dishCount: 25,
      minDishPrice: 184,
      maxDishPrice: 277,
      vegCount: 17,
      nonVegCount: 4,
      eggCount: 4,
      jainCount: 0,
      isVegFriendly: true,
      isPureVeg: false,
      hasJainOptions: false,
    });
    const bySlug = await request(ctx.app).get("/api/restaurants/r059-grill-cafe-59");
    expect(bySlug.body.restaurant.id).toBe("R059");

    const missing = await request(ctx.app).get("/api/restaurants/NOPE");
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe("RESTAURANT_NOT_FOUND");
  });

  it("returns the real menu with raw dataset fields and no invented categories", async () => {
    const res = await request(ctx.app).get("/api/restaurants/R059/menu");
    expect(res.status).toBe(200);
    expect(res.body.restaurant.id).toBe("R059");
    expect(res.body.dishes).toHaveLength(25);
    expect(res.body.categories).toEqual([]);
    const dish = res.body.dishes.find((d) => d.id === "D1472");
    expect(dish).toMatchObject({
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

    const vegOnly = await request(ctx.app).get("/api/restaurants/R059/menu?vegType=veg");
    expect(vegOnly.body.dishes).toHaveLength(17);
    expect(vegOnly.body.dishes.every((d) => d.veg_type === "veg")).toBe(true);

    const eggOnly = await request(ctx.app).get("/api/restaurants/R059/menu?vegType=egg");
    expect(eggOnly.body.dishes).toHaveLength(4);

    const jainAtR059 = await request(ctx.app).get("/api/restaurants/R059/menu?jainFriendly=true");
    expect(jainAtR059.body.dishes).toEqual([]);

    const jainAtR001 = await request(ctx.app).get("/api/restaurants/R001/menu?jainFriendly=true");
    expect(jainAtR001.body.dishes.length).toBeGreaterThan(0);
    expect(jainAtR001.body.dishes.every((d) => d.jain_friendly === true)).toBe(true);

    const closedMenu = await request(ctx.app).get("/api/restaurants/R013/menu");
    expect(closedMenu.status).toBe(200);
    expect(closedMenu.body.restaurant.isOpen).toBe(false);
    expect(closedMenu.body.dishes).toHaveLength(25);
  });

  it("returns dish details and supports the dish discovery list", async () => {
    const res = await request(ctx.app).get("/api/dishes/D1472");
    expect(res.status).toBe(200);
    expect(res.body.dish).toMatchObject({
      id: "D1472",
      name: "Schezwan Fried Rice (Combo)",
      price: 231,
      veg_type: "veg",
      allergens: ["soy"],
    });
    expect(res.body.restaurant.id).toBe("R059");

    const missing = await request(ctx.app).get("/api/dishes/D9999");
    expect(missing.status).toBe(404);

    const listRes = await request(ctx.app)
      .get("/api/dishes")
      .query({ q: "quinoa", maxPrice: 350, openOnly: "true", limit: 50 });
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.length).toBeGreaterThan(0);
    expect(listRes.body.data.every((d) => d.price <= 350)).toBe(true);
    expect(listRes.body.data.every((d) => d.name.toLowerCase().includes("quinoa"))).toBe(true);

    const vegOnly = await request(ctx.app)
      .get("/api/dishes")
      .query({ vegFriendlyOnly: "true", jainFriendly: "true", limit: 100 });
    expect(vegOnly.body.data.every((d) => d.veg_type === "veg" && d.jain_friendly)).toBe(true);
  });

  it("serves the catalogue snapshot for the scripted Genie demo", async () => {
    const res = await request(ctx.app).get("/api/catalog");
    expect(res.status).toBe(200);
    expect(res.body.restaurants).toHaveLength(120);
    expect(res.body.dishes).toHaveLength(3000);
    expect(res.body.cities).toHaveLength(6);
    expect(res.body.cuisines).toHaveLength(8);
  });
});

describe("ETA calculation (preparation time + distance-based travel time)", () => {
  const restaurant = { lat: 18.478, lng: 73.81146 };
  const puneUser = { lat: 18.5204, lng: 73.8567 };

  it("adds Haversine travel time to preparation time", () => {
    const distance = haversineKm(puneUser, restaurant);
    expect(distance).toBeGreaterThan(6);
    expect(distance).toBeLessThan(7);
    const travel = estimateTravelMinutes(distance, 20);
    const eta = estimateEta({ restaurant, userLocation: puneUser, prepMinutes: 30 });
    expect(eta).toMatchObject({
      needsAddress: false,
      prepMinutes: 30,
      travelMinutes: travel,
      totalMinutes: 30 + travel,
      speedKmh: 20,
      method: "haversine",
      liveTraffic: false,
      message: null,
    });
    expect(eta.distanceKm).toBeCloseTo(distance, 10);
  });

  it("asks for an address when no valid location is shared", () => {
    for (const userLocation of [undefined, null, {}, { lat: 999, lng: 0 }]) {
      const eta = estimateEta({ restaurant, userLocation, prepMinutes: 30 });
      expect(eta).toMatchObject({
        needsAddress: true,
        prepMinutes: 30,
        travelMinutes: null,
        totalMinutes: 30,
        distanceKm: null,
        message: "Travel ETA needs an address — share your location to add travel time.",
      });
    }
  });

  it("reports missing restaurant coordinates without inventing distance", () => {
    const eta = estimateEta({ restaurant: { name: "Nowhere" }, userLocation: puneUser, prepMinutes: 10 });
    expect(eta).toMatchObject({
      needsAddress: false,
      travelMinutes: null,
      totalMinutes: 10,
      message: "Travel ETA needs the restaurant's coordinates.",
    });
  });
});
