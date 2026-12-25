/**
 * Preparation + travel ETA utility (Phase 2).
 *
 *   ETA = preparation time + estimated travel time
 *
 * - Preparation time comes from the dataset's `prep_minutes`. For an order,
 *   the kitchen's prep time is the longest prep time among its dishes (dishes
 *   are cooked in parallel; documented assumption).
 * - Travel time uses the dataset restaurant's `lat`/`lng` and an explicitly
 *   provided user location. Distance is the great-circle Haversine distance
 *   between the two points.
 * - Travel time = distance / assumed average urban speed. The speed is a
 *   clearly-labelled planning assumption, NOT live traffic or a routing engine.
 * - No user coordinates are ever invented: without a valid user location the
 *   utility returns `available: false`, `needsAddress: true` and a message
 *   saying the travel ETA needs an address/location.
 */

export const EARTH_RADIUS_KM = 6371.0088;
/** Assumed average urban delivery speed in km/h — not live traffic. */
export const DEFAULT_TRAVEL_SPEED_KMH = 20;
export const ETA_NEEDS_ADDRESS_MESSAGE =
  "Travel ETA needs an address — share your location to add travel time.";

/** True only for finite, in-range { lat, lng } coordinates. */
export function validCoordinates(value) {
  if (!value || typeof value !== "object") return false;
  const lat = Number(value.lat);
  const lng = Number(value.lng);
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

/**
 * Great-circle distance in kilometres between two { lat, lng } points using
 * the Haversine formula. Returns null when either point is invalid.
 */
export function haversineKm(from, to) {
  if (!validCoordinates(from) || !validCoordinates(to)) return null;
  const lat1 = toRadians(Number(from.lat));
  const lat2 = toRadians(Number(to.lat));
  const dLat = lat2 - lat1;
  const dLng = toRadians(Number(to.lng) - Number(from.lng));
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Converts a distance to travel minutes at an assumed average speed.
 * Rounds up to whole minutes, with a 1-minute floor for any non-zero trip.
 */
export function estimateTravelMinutes(distanceKm, speedKmh = DEFAULT_TRAVEL_SPEED_KMH) {
  const km = Number(distanceKm);
  const speed = Number(speedKmh);
  if (!Number.isFinite(km) || km < 0 || !Number.isFinite(speed) || speed <= 0) return null;
  if (km === 0) return 0;
  return Math.max(1, Math.ceil((km / speed) * 60));
}

/**
 * Travel-only ETA between a restaurant (raw lat/lng fields) and a user location.
 * Never guesses a location. Returned object shape:
 *   { available, needsAddress, reason, distanceKm, travelMinutes, speedKmh,
 *     method, liveTraffic, message }
 */
export function estimateTravelEta({
  restaurant,
  userLocation,
  speedKmh = DEFAULT_TRAVEL_SPEED_KMH,
} = {}) {
  const restaurantLocation = restaurant ? { lat: restaurant.lat, lng: restaurant.lng } : null;
  if (!validCoordinates(restaurantLocation)) {
    return {
      available: false,
      needsAddress: false,
      reason: "restaurant-location-missing",
      distanceKm: null,
      travelMinutes: null,
      speedKmh,
      method: "haversine",
      liveTraffic: false,
      message: "Travel ETA needs the restaurant's coordinates.",
    };
  }
  if (!validCoordinates(userLocation)) {
    return {
      available: false,
      needsAddress: true,
      reason: "user-location-missing",
      distanceKm: null,
      travelMinutes: null,
      speedKmh,
      method: "haversine",
      liveTraffic: false,
      message: ETA_NEEDS_ADDRESS_MESSAGE,
    };
  }
  const distanceKm = haversineKm(userLocation, restaurantLocation);
  const travelMinutes = estimateTravelMinutes(distanceKm, speedKmh);
  return {
    available: true,
    needsAddress: false,
    reason: null,
    distanceKm,
    travelMinutes,
    speedKmh,
    method: "haversine",
    liveTraffic: false,
    message: null,
  };
}

function prepMinutesOf(dish) {
  const raw = dish?.prep_minutes ?? dish?.prepMinutes;
  const minutes = Number(raw);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : 0;
}

/** ETA for a single dish: its prep_minutes + estimated travel time. */
export function estimateDishEta({
  dish,
  restaurant,
  userLocation,
  speedKmh = DEFAULT_TRAVEL_SPEED_KMH,
} = {}) {
  const prepMinutes = prepMinutesOf(dish);
  const travel = estimateTravelEta({ restaurant, userLocation, speedKmh });
  return {
    ...travel,
    prepMinutes,
    totalMinutes: travel.available ? prepMinutes + travel.travelMinutes : null,
    formula: "preparation time + estimated travel time",
  };
}

/**
 * ETA for an order: max prep_minutes across the dishes + estimated travel time.
 */
export function estimateOrderEta({
  dishes = [],
  restaurant,
  userLocation,
  speedKmh = DEFAULT_TRAVEL_SPEED_KMH,
} = {}) {
  const prepList = dishes.map(prepMinutesOf);
  const prepMinutes = prepList.length > 0 ? Math.max(...prepList) : 0;
  const travel = estimateTravelEta({ restaurant, userLocation, speedKmh });
  return {
    ...travel,
    prepMinutes,
    dishCount: dishes.length,
    totalMinutes: travel.available ? prepMinutes + travel.travelMinutes : null,
    formula: "longest dish preparation time + estimated travel time",
  };
}
