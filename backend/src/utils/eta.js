/**
 * ETA = preparation time + distance-based travel time.
 *
 * - Preparation time: the longest dataset `prep_minutes` among the cart dishes
 *   (dishes are cooked in parallel). This is a documented assumption.
 * - Travel time: great-circle Haversine distance between the restaurant's
 *   dataset lat/lng and the user's explicitly shared location, divided by an
 *   assumed average urban speed (default 20 km/h). It is NOT live traffic.
 * - Without a valid shared location, travelMinutes is null, needsAddress is
 *   true and totalMinutes is preparation time only. No address is geocoded and
 *   no coordinates are invented.
 */
export const EARTH_RADIUS_KM = 6371.0088;
export const DEFAULT_TRAVEL_SPEED_KMH = 20;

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

export function estimateTravelMinutes(distanceKm, speedKmh = DEFAULT_TRAVEL_SPEED_KMH) {
  const km = Number(distanceKm);
  const speed = Number(speedKmh);
  if (!Number.isFinite(km) || km < 0 || !Number.isFinite(speed) || speed <= 0) return null;
  if (km === 0) return 0;
  return Math.max(1, Math.ceil((km / speed) * 60));
}

/**
 * @param {object} params
 * @param {{lat:number,lng:number}} params.restaurant dataset restaurant row
 * @param {{lat:number,lng:number}|null} params.userLocation explicitly shared location
 * @param {number} [params.speedKmh]
 * @param {number} [params.prepMinutes]
 */
export function estimateEta({
  restaurant,
  userLocation,
  speedKmh = DEFAULT_TRAVEL_SPEED_KMH,
  prepMinutes = 0,
} = {}) {
  const base = {
    formula: "preparation time + estimated travel time",
    prepMinutes,
    travelMinutes: null,
    totalMinutes: prepMinutes,
    distanceKm: null,
    speedKmh,
    method: "haversine",
    liveTraffic: false,
    needsAddress: true,
    message: "Travel ETA needs an address — share your location to add travel time.",
  };
  const restaurantLocation = restaurant ? { lat: restaurant.lat, lng: restaurant.lng } : null;
  if (!validCoordinates(restaurantLocation)) {
    return {
      ...base,
      needsAddress: false,
      totalMinutes: prepMinutes > 0 ? prepMinutes : null,
      message: "Travel ETA needs the restaurant's coordinates.",
    };
  }
  if (!validCoordinates(userLocation)) return base;

  const distanceKm = haversineKm(userLocation, restaurantLocation);
  const travelMinutes = estimateTravelMinutes(distanceKm, speedKmh);
  return {
    ...base,
    travelMinutes,
    totalMinutes: prepMinutes + travelMinutes,
    distanceKm,
    needsAddress: false,
    message: null,
  };
}
