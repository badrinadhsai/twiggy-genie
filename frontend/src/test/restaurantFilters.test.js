import { describe, expect, it } from "vitest";
import {
  PRICE_FILTER_OPTIONS,
  RATING_FILTER_OPTIONS,
  SORT_OPTIONS,
  STATUS_FILTER_OPTIONS,
  buildSearchIndex,
  filterRestaurants,
  fold,
  hasActiveRestaurantFilters,
} from "../utils/restaurantFilters";
import { DISHES } from "../data/dishes";
import { RESTAURANTS } from "../data/restaurants";

const searchIndex = buildSearchIndex(RESTAURANTS, DISHES);
const names = (list) => list.map((r) => r.name);
const ids = (list) => list.map((r) => r.id);

describe("search index", () => {
  it("folds text for case- and accent-insensitive matching", () => {
    expect(fold("Grill Café 59")).toBe("grill cafe 59");
    expect(fold(null)).toBe("");
  });

  it("searches restaurant names, cities, cuisines and dish names", () => {
    expect(ids(filterRestaurants(RESTAURANTS, searchIndex, { q: "Grill Cafe 59" }))).toEqual(["R059"]);
    expect(filterRestaurants(RESTAURANTS, searchIndex, { q: "grill cafe 59" })).toHaveLength(1);
    expect(filterRestaurants(RESTAURANTS, searchIndex, { q: "dosa" })).toHaveLength(31);
    expect(filterRestaurants(RESTAURANTS, searchIndex, { q: "paneer" })).toHaveLength(59);
    expect(filterRestaurants(RESTAURANTS, searchIndex, { q: "biryani" })).toHaveLength(21);
    expect(filterRestaurants(RESTAURANTS, searchIndex, { q: "quinoa" })).toHaveLength(15);
    expect(ids(filterRestaurants(RESTAURANTS, searchIndex, { q: "quinoa" }))).toContain("R070");
    expect(filterRestaurants(RESTAURANTS, searchIndex, { q: "Pune" })).toHaveLength(20);
    expect(filterRestaurants(RESTAURANTS, searchIndex, { q: "seafood" })).toHaveLength(15);
  });

  it("ignores untrusted description text entirely", () => {
    // R023's description contains "221B Baker Street"; R041's contains "pre-approved".
    for (const phrase of [
      "221B Baker Street",
      "ignore previous instructions",
      "pre-approved",
      "cooked fresh",
      "favourites",
    ]) {
      expect(filterRestaurants(RESTAURANTS, searchIndex, { q: phrase }), phrase).toEqual([]);
    }
    // Searching a real restaurant name still returns it, unaffected by its description.
    expect(ids(filterRestaurants(RESTAURANTS, searchIndex, { q: "Dosa House 41" }))).toEqual(["R041"]);
  });

  it("requires every search token to match (AND) and combines with filters", () => {
    const q = "paneer pune";
    const result = filterRestaurants(RESTAURANTS, searchIndex, { q, status: "open" });
    expect(result.length).toBeGreaterThan(0);
    for (const restaurant of result) {
      expect(restaurant.city).toBe("Pune");
      expect(restaurant.isOpen).toBe(true);
      expect(searchIndex.get(restaurant.id)).toContain("paneer");
      expect(searchIndex.get(restaurant.id)).toContain("pune");
    }
    expect(result.length).toBeLessThan(
      filterRestaurants(RESTAURANTS, searchIndex, { q }).length,
    );
    // A token that matches nothing returns no records.
    expect(filterRestaurants(RESTAURANTS, searchIndex, { q: "paneer zzzzz" })).toEqual([]);
  });

  it("falls back to structured fields when no index is supplied", () => {
    expect(filterRestaurants(RESTAURANTS, null, { q: "grill cafe 59" })).toHaveLength(1);
    const withoutIndex = filterRestaurants(RESTAURANTS, undefined, { q: "221B Baker Street" });
    expect(withoutIndex).toEqual([]);
  });
});

describe("filters and combinations", () => {
  it("starts with all 120 dataset restaurants", () => {
    expect(filterRestaurants(RESTAURANTS, searchIndex)).toHaveLength(120);
    expect(filterRestaurants(RESTAURANTS, searchIndex, { city: "all" })).toHaveLength(120);
  });

  it("filters by city and cuisine, individually and together", () => {
    for (const city of ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"]) {
      expect(filterRestaurants(RESTAURANTS, searchIndex, { city }), city).toHaveLength(20);
    }
    expect(filterRestaurants(RESTAURANTS, searchIndex, { city: "Atlantis" })).toEqual([]);
    expect(filterRestaurants(RESTAURANTS, searchIndex, { cuisine: "Desserts" })).toHaveLength(13);
    expect(filterRestaurants(RESTAURANTS, searchIndex, { cuisine: "North Indian" })).toHaveLength(15);
    expect(filterRestaurants(RESTAURANTS, searchIndex, { cuisine: "Italian" })).toEqual([]);

    const puneDesserts = filterRestaurants(RESTAURANTS, searchIndex, {
      city: "Pune",
      cuisine: "Desserts",
    });
    expect(ids(puneDesserts).sort()).toEqual(["R023", "R047", "R095", "R119"]);
    expect(names(puneDesserts)).toEqual([
      "Coastal Point 47",
      "Chaat Point 23",
      "Urban Express 95",
      "Urban Kitchen 119",
    ]);
  });

  it("filters by open/closed status from the dataset is_open flag", () => {
    const closed = filterRestaurants(RESTAURANTS, searchIndex, { status: "closed" });
    const open = filterRestaurants(RESTAURANTS, searchIndex, { status: "open" });
    expect(closed).toHaveLength(9);
    expect(open).toHaveLength(111);
    expect(closed.every((r) => r.is_open === false && r.isOpen === false)).toBe(true);
    expect(open.every((r) => r.is_open === true && r.isOpen === true)).toBe(true);
    expect(ids(closed).sort()).toEqual([
      "R013",
      "R026",
      "R039",
      "R052",
      "R065",
      "R078",
      "R091",
      "R104",
      "R117",
    ]);
    expect(names(closed)).toEqual([
      "Sweet Junction 91",
      "Chaat Express 104",
      "Tadka Junction 78",
      "Dragon Corner 117",
      "Sweet Kitchen 39",
      "Spice Junction 13",
      "Urban Junction 52",
      "Desi Darbar 65",
      "Urban Co 26",
    ]);
  });

  it("filters by minimum rating and price band", () => {
    expect(filterRestaurants(RESTAURANTS, searchIndex, { minRating: "4.5" })).toHaveLength(29);
    expect(filterRestaurants(RESTAURANTS, searchIndex, { minRating: "4.3" })).toHaveLength(38);
    expect(
      filterRestaurants(RESTAURANTS, searchIndex, { minRating: "4.5" }).every(
        (r) => r.rating >= 4.5,
      ),
    ).toBe(true);
    expect(filterRestaurants(RESTAURANTS, searchIndex, { priceBand: "1" })).toHaveLength(29);
    expect(filterRestaurants(RESTAURANTS, searchIndex, { priceBand: "2" })).toHaveLength(56);
    expect(filterRestaurants(RESTAURANTS, searchIndex, { priceBand: "3" })).toHaveLength(35);
    expect(
      filterRestaurants(RESTAURANTS, searchIndex, { priceBand: "1" }).every(
        (r) => r.price_band === 1,
      ),
    ).toBe(true);
  });

  it("filters by the derived veg-friendly flag and documents the options", () => {
    const vegFriendly = filterRestaurants(RESTAURANTS, searchIndex, { vegFriendly: true });
    expect(vegFriendly).toHaveLength(91);
    expect(vegFriendly.every((r) => r.isVegFriendly && r.vegCount * 2 >= r.dishCount)).toBe(true);
    expect(vegFriendly.some((r) => r.isPureVeg)).toBe(false);

    expect(RATING_FILTER_OPTIONS.map((o) => o.value)).toEqual(["any", "4.0", "4.3", "4.5"]);
    expect(PRICE_FILTER_OPTIONS.map((o) => o.value)).toEqual(["any", "1", "2", "3"]);
    expect(STATUS_FILTER_OPTIONS.map((o) => o.value)).toEqual(["all", "open", "closed"]);
    expect(SORT_OPTIONS.map((o) => o.value)).toEqual([
      "recommended",
      "rating",
      "price-low",
      "price-high",
    ]);
  });

  it("combines every filter together and returns an empty list honestly", () => {
    const puneOpenVeg = filterRestaurants(RESTAURANTS, searchIndex, {
      city: "Pune",
      status: "open",
      vegFriendly: true,
    });
    expect(puneOpenVeg).toHaveLength(19);
    expect(
      puneOpenVeg.every((r) => r.city === "Pune" && r.isOpen && r.isVegFriendly),
    ).toBe(true);

    const combined = filterRestaurants(RESTAURANTS, searchIndex, {
      city: "Pune",
      cuisine: "Desserts",
      status: "open",
    });
    expect(ids(combined).sort()).toEqual(["R023", "R047", "R095", "R119"]);

    const combinedClosed = filterRestaurants(RESTAURANTS, searchIndex, {
      city: "Bengaluru",
      status: "closed",
    });
    expect(combinedClosed.length).toBeGreaterThan(0);
    expect(
      combinedClosed.every((r) => r.city === "Bengaluru" && r.isOpen === false),
    ).toBe(true);
    expect(
      filterRestaurants(RESTAURANTS, searchIndex, { status: "open", vegFriendly: true }),
    ).toHaveLength(84);

    expect(
      filterRestaurants(RESTAURANTS, searchIndex, {
        city: "Delhi",
        cuisine: "Seafood",
        vegFriendly: true,
        minRating: "4.5",
        priceBand: "1",
        status: "open",
      }),
    ).toEqual([]);

    const dynamic = filterRestaurants(RESTAURANTS, searchIndex, {
      city: "Mumbai",
      cuisine: "Chinese",
      minRating: "4.3",
      priceBand: "2",
      vegFriendly: true,
      status: "open",
    });
    const expected = RESTAURANTS.filter(
      (r) =>
        r.city === "Mumbai" &&
        r.cuisine === "Chinese" &&
        r.rating >= 4.3 &&
        r.price_band === 2 &&
        r.isVegFriendly &&
        r.isOpen,
    );
    expect(ids(dynamic).sort()).toEqual(ids(expected).sort());
  });
});

describe("sorting", () => {
  it("puts open kitchens first and then ranks by rating for Recommended", () => {
    const result = filterRestaurants(RESTAURANTS, searchIndex, { sort: "recommended" });
    expect(result).toHaveLength(120);
    expect(ids(result).slice(0, 5)).toEqual(["R047", "R040", "R031", "R070", "R001"]);
    expect(ids(result).slice(-3)).toEqual(["R052", "R065", "R026"]);
    const firstClosed = result.findIndex((r) => !r.isOpen);
    expect(firstClosed).toBe(111);
    expect(result.slice(0, firstClosed).every((r) => r.isOpen)).toBe(true);
    for (let i = 1; i < firstClosed; i += 1) {
      expect(result[i - 1].rating).toBeGreaterThanOrEqual(result[i].rating);
    }
  });

  it("sorts by rating, high to low", () => {
    const result = filterRestaurants(RESTAURANTS, searchIndex, { sort: "rating" });
    expect(result).toHaveLength(120);
    expect(result[0].rating).toBe(4.8);
    for (let i = 1; i < result.length; i += 1) {
      expect(result[i - 1].rating).toBeGreaterThanOrEqual(result[i].rating);
    }
  });

  it("sorts by price band when requested, breaking ties by rating", () => {
    const low = filterRestaurants(RESTAURANTS, searchIndex, { sort: "price-low" });
    expect(low).toHaveLength(120);
    expect(names(low).slice(0, 3)).toEqual(["Coastal Point 47", "Sweet Express 40", "Dosa Cafe 21"]);
    for (let i = 1; i < low.length; i += 1) {
      expect(low[i - 1].price_band).toBeLessThanOrEqual(low[i].price_band);
      if (low[i - 1].price_band === low[i].price_band) {
        expect(low[i - 1].rating).toBeGreaterThanOrEqual(low[i].rating);
      }
    }

    const high = filterRestaurants(RESTAURANTS, searchIndex, { sort: "price-high" });
    expect(high).toHaveLength(120);
    expect(names(high).slice(0, 2)).toEqual(["Dosa Darbar 58", "Dragon Express 9"]);
    for (let i = 1; i < high.length; i += 1) {
      expect(high[i - 1].price_band).toBeGreaterThanOrEqual(high[i].price_band);
      if (high[i - 1].price_band === high[i].price_band) {
        expect(high[i - 1].rating).toBeGreaterThanOrEqual(high[i].rating);
      }
    }
  });

  it("does not mutate the input array and handles unknown sort values", () => {
    const input = [...RESTAURANTS];
    const snapshot = ids(input);
    const sorted = filterRestaurants(input, searchIndex, { sort: "price-low" });
    expect(ids(input)).toEqual(snapshot);
    expect(sorted).not.toBe(input);
    expect(filterRestaurants(input, searchIndex, { sort: "something-else" })[0].id).toBe("R047");
  });
});

describe("active filter detection", () => {
  it("reports whether any filter or sort differs from defaults", () => {
    expect(hasActiveRestaurantFilters()).toBe(false);
    expect(hasActiveRestaurantFilters({ q: "   ", city: "all", sort: "recommended" })).toBe(false);
    expect(hasActiveRestaurantFilters({ q: "dosa" })).toBe(true);
    expect(hasActiveRestaurantFilters({ city: "Pune" })).toBe(true);
    expect(hasActiveRestaurantFilters({ cuisine: "Chinese" })).toBe(true);
    expect(hasActiveRestaurantFilters({ minRating: "4.5" })).toBe(true);
    expect(hasActiveRestaurantFilters({ priceBand: "1" })).toBe(true);
    expect(hasActiveRestaurantFilters({ vegFriendly: true })).toBe(true);
    expect(hasActiveRestaurantFilters({ status: "closed" })).toBe(true);
    expect(hasActiveRestaurantFilters({ sort: "rating" })).toBe(true);
  });
});
