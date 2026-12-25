import { describe, expect, it } from "vitest";
import {
  DEFAULT_TRAVEL_SPEED_KMH,
  EARTH_RADIUS_KM,
  ETA_NEEDS_ADDRESS_MESSAGE,
  estimateDishEta,
  estimateOrderEta,
  estimateTravelEta,
  estimateTravelMinutes,
  haversineKm,
  validCoordinates,
} from "../utils/eta";
import { DISHES_BY_ID } from "../data/dishes";
import { RESTAURANTS_BY_ID } from "../data/restaurants";

const GRILL_CAFE = RESTAURANTS_BY_ID.R059; // Pune, lat 18.478, lng 73.81146
const PUNE_USER = { lat: 18.5204, lng: 73.8567 };

describe("coordinate validation and Haversine distance", () => {
  it("accepts only finite, in-range coordinate pairs", () => {
    expect(validCoordinates({ lat: 0, lng: 0 })).toBe(true);
    expect(validCoordinates({ lat: "18.52", lng: "73.85" })).toBe(true);
    expect(validCoordinates({ lat: -90, lng: 180 })).toBe(true);
    expect(validCoordinates(null)).toBe(false);
    expect(validCoordinates(undefined)).toBe(false);
    expect(validCoordinates({})).toBe(false);
    expect(validCoordinates({ lat: 91, lng: 0 })).toBe(false);
    expect(validCoordinates({ lat: 0, lng: -181 })).toBe(false);
    expect(validCoordinates({ lat: Number.NaN, lng: 0 })).toBe(false);
    expect(validCoordinates({ lat: 12, lng: "not-a-number" })).toBe(false);
  });

  it("computes great-circle distance with the Haversine formula", () => {
    expect(EARTH_RADIUS_KM).toBe(6371.0088);
    // One degree of longitude on the equator is ~111.195 km.
    expect(haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(111.195, 2);
    expect(haversineKm({ lat: 18.478, lng: 73.81146 }, { lat: 18.478, lng: 73.81146 })).toBe(0);
    expect(haversineKm(null, { lat: 0, lng: 0 })).toBeNull();
    expect(haversineKm({ lat: 0, lng: 0 }, { lat: 200, lng: 0 })).toBeNull();

    // R059 is in Pune; the reference user point is roughly 6–7 km away.
    const distance = haversineKm(PUNE_USER, GRILL_CAFE);
    expect(distance).toBeGreaterThan(6);
    expect(distance).toBeLessThan(7);
    expect(haversineKm(GRILL_CAFE, PUNE_USER)).toBeCloseTo(distance, 12);
  });
});

describe("travel minutes", () => {
  it("rounds up at the assumed average speed with a 1-minute floor", () => {
    expect(DEFAULT_TRAVEL_SPEED_KMH).toBe(20);
    expect(estimateTravelMinutes(10)).toBe(30);
    expect(estimateTravelMinutes(10, 20)).toBe(30);
    expect(estimateTravelMinutes(10, 30)).toBe(20);
    expect(estimateTravelMinutes(0.1)).toBe(1);
    expect(estimateTravelMinutes(0)).toBe(0);
    expect(estimateTravelMinutes(-1)).toBeNull();
    expect(estimateTravelMinutes(5, 0)).toBeNull();
    expect(estimateTravelMinutes("bad", 20)).toBeNull();
  });
});

describe("estimateTravelEta", () => {
  it("clearly asks for an address when no user location is available", () => {
    for (const userLocation of [undefined, null, {}, { lat: 999, lng: 0 }]) {
      const eta = estimateTravelEta({ restaurant: GRILL_CAFE, userLocation });
      expect(eta).toEqual({
        available: false,
        needsAddress: true,
        reason: "user-location-missing",
        distanceKm: null,
        travelMinutes: null,
        speedKmh: 20,
        method: "haversine",
        liveTraffic: false,
        message: ETA_NEEDS_ADDRESS_MESSAGE,
      });
      expect(eta.message).toMatch(/needs an address/i);
    }
    expect(ETA_NEEDS_ADDRESS_MESSAGE).toBe(
      "Travel ETA needs an address — share your location to add travel time.",
    );
  });

  it("reports missing restaurant coordinates without asking for the user's address", () => {
    const eta = estimateTravelEta({
      restaurant: { name: "Nowhere Kitchen" },
      userLocation: PUNE_USER,
    });
    expect(eta).toMatchObject({
      available: false,
      needsAddress: false,
      reason: "restaurant-location-missing",
      distanceKm: null,
      travelMinutes: null,
      message: "Travel ETA needs the restaurant's coordinates.",
    });
    expect(estimateTravelEta().reason).toBe("restaurant-location-missing");
  });

  it("is zero travel time when the user is at the restaurant", () => {
    const eta = estimateTravelEta({
      restaurant: GRILL_CAFE,
      userLocation: { lat: GRILL_CAFE.lat, lng: GRILL_CAFE.lng },
    });
    expect(eta).toMatchObject({
      available: true,
      needsAddress: false,
      reason: null,
      distanceKm: 0,
      travelMinutes: 0,
      method: "haversine",
      liveTraffic: false,
      message: null,
    });
  });

  it("combines real restaurant coordinates with an explicit user location", () => {
    const distanceKm = haversineKm(PUNE_USER, GRILL_CAFE);
    const eta = estimateTravelEta({ restaurant: GRILL_CAFE, userLocation: PUNE_USER });
    expect(eta.available).toBe(true);
    expect(eta.needsAddress).toBe(false);
    expect(eta.distanceKm).toBeCloseTo(distanceKm, 12);
    expect(eta.travelMinutes).toBe(Math.ceil((distanceKm / 20) * 60));
    expect(eta.speedKmh).toBe(20);
    expect(eta.method).toBe("haversine");
    expect(eta.liveTraffic).toBe(false);
    expect(eta.message).toBeNull();

    const faster = estimateTravelEta({
      restaurant: GRILL_CAFE,
      userLocation: PUNE_USER,
      speedKmh: 30,
    });
    expect(faster.travelMinutes).toBeLessThanOrEqual(eta.travelMinutes);
    expect(faster.speedKmh).toBe(30);
  });
});

describe("dish and order ETA (preparation time + estimated travel time)", () => {
  it("uses a dish's dataset prep_minutes plus travel time", () => {
    const dish = DISHES_BY_ID.D1472; // Schezwan Fried Rice (Combo), prep 30
    const unavailable = estimateDishEta({ dish, restaurant: GRILL_CAFE });
    expect(unavailable).toMatchObject({
      available: false,
      needsAddress: true,
      prepMinutes: 30,
      totalMinutes: null,
      liveTraffic: false,
      formula: "preparation time + estimated travel time",
    });

    const travel = estimateTravelEta({ restaurant: GRILL_CAFE, userLocation: PUNE_USER });
    const eta = estimateDishEta({
      dish,
      restaurant: GRILL_CAFE,
      userLocation: PUNE_USER,
    });
    expect(eta.available).toBe(true);
    expect(eta.prepMinutes).toBe(30);
    expect(eta.travelMinutes).toBe(travel.travelMinutes);
    expect(eta.totalMinutes).toBe(30 + travel.travelMinutes);
    expect(eta.distanceKm).toBeCloseTo(travel.distanceKm, 12);
    expect(eta.formula).toBe("preparation time + estimated travel time");
  });

  it("uses the longest dish preparation time for a whole order", () => {
    const dishes = [DISHES_BY_ID.D1471, DISHES_BY_ID.D1472]; // prep 12 and 30
    const travel = estimateTravelEta({ restaurant: GRILL_CAFE, userLocation: PUNE_USER });

    const unavailable = estimateOrderEta({ dishes, restaurant: GRILL_CAFE });
    expect(unavailable).toMatchObject({
      available: false,
      needsAddress: true,
      prepMinutes: 30,
      dishCount: 2,
      totalMinutes: null,
      formula: "longest dish preparation time + estimated travel time",
    });

    const eta = estimateOrderEta({
      dishes,
      restaurant: GRILL_CAFE,
      userLocation: PUNE_USER,
    });
    expect(eta.prepMinutes).toBe(30);
    expect(eta.dishCount).toBe(2);
    expect(eta.travelMinutes).toBe(travel.travelMinutes);
    expect(eta.totalMinutes).toBe(30 + travel.travelMinutes);
    expect(eta.available).toBe(true);
    expect(eta.liveTraffic).toBe(false);
  });

  it("handles empty orders and missing prep values without inventing time", () => {
    const empty = estimateOrderEta({ dishes: [], restaurant: GRILL_CAFE });
    expect(empty.prepMinutes).toBe(0);
    expect(empty.dishCount).toBe(0);
    expect(empty.totalMinutes).toBeNull();
    expect(empty.needsAddress).toBe(true);

    const noPrep = estimateDishEta({
      dish: { id: "unknown", name: "Mystery dish" },
      restaurant: GRILL_CAFE,
      userLocation: PUNE_USER,
    });
    expect(noPrep.prepMinutes).toBe(0);
    expect(noPrep.totalMinutes).toBe(noPrep.travelMinutes);
  });
});
