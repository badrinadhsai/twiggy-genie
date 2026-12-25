import { useCallback, useEffect, useState } from "react";
import { validCoordinates } from "../utils/eta";

export const USER_LOCATION_KEY = "twiggy-genie-user-location-v1";
const LOCATION_EVENT = "twiggy-genie-location-change";

function readStoredLocation() {
  try {
    const raw = sessionStorage.getItem(USER_LOCATION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const coords = { lat: Number(parsed?.lat), lng: Number(parsed?.lng) };
    return validCoordinates(coords) ? coords : null;
  } catch {
    return null;
  }
}

function writeStoredLocation(location) {
  try {
    if (location) {
      sessionStorage.setItem(
        USER_LOCATION_KEY,
        JSON.stringify({ lat: location.lat, lng: location.lng }),
      );
    } else {
      sessionStorage.removeItem(USER_LOCATION_KEY);
    }
  } catch {
    /* storage unavailable — the in-memory state still works */
  }
}

function emitChange() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(LOCATION_EVENT));
  }
}

/**
 * Explicit, opt-in browser geolocation for travel ETA.
 * - Never reads or guesses coordinates from the profile or address text.
 * - Coordinates stay in sessionStorage for this browser tab only.
 * - status: "idle" | "requesting" | "ready" | "denied" | "unavailable" | "unsupported" | "error"
 */
export function useUserLocation() {
  const [location, setLocation] = useState(() => readStoredLocation());
  const [status, setStatus] = useState(() => (readStoredLocation() ? "ready" : "idle"));
  const [error, setError] = useState(null);

  useEffect(() => {
    const sync = () => {
      const stored = readStoredLocation();
      setLocation(stored);
      setStatus((prev) => {
        if (stored) return "ready";
        return prev === "requesting" ? prev : "idle";
      });
      if (stored) setError(null);
    };
    window.addEventListener(LOCATION_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(LOCATION_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const requestLocation = useCallback(() => {
    if (
      typeof navigator === "undefined" ||
      !navigator.geolocation ||
      typeof navigator.geolocation.getCurrentPosition !== "function"
    ) {
      setStatus("unsupported");
      setError("Location isn't available in this browser. Travel ETA needs an address or location.");
      return;
    }
    setStatus("requesting");
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const coords = {
          lat: Number(position?.coords?.latitude),
          lng: Number(position?.coords?.longitude),
        };
        if (!validCoordinates(coords)) {
          setStatus("error");
          setError("We couldn't read a valid location. Travel ETA needs an address or location.");
          return;
        }
        writeStoredLocation(coords);
        setLocation(coords);
        setStatus("ready");
        setError(null);
        emitChange();
      },
      (geoError) => {
        if (geoError?.code === 1) {
          setStatus("denied");
          setError("Location permission was denied. Travel ETA needs an address or location.");
        } else {
          setStatus("unavailable");
          setError("We couldn't get your location right now. Travel ETA needs an address or location.");
        }
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }, []);

  const clearLocation = useCallback(() => {
    writeStoredLocation(null);
    setLocation(null);
    setStatus("idle");
    setError(null);
    emitChange();
  }, []);

  return { location, status, error, requestLocation, clearLocation };
}
