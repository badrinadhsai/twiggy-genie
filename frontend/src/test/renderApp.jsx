import { StrictMode } from "react";
import { render } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import App from "../App";
import { ToastProvider } from "../context/ToastContext";
import { CatalogProvider } from "../context/CatalogContext";
import { AuthProvider } from "../context/AuthContext";
import { CartProvider } from "../context/CartContext";
import { TOKEN_KEY } from "../services/api";
import { createMockUser, seedServerCart } from "./mockBackend";

export const CART_KEY = "twiggy-genie-demo-cart-v1"; // legacy key kept for imports in older tests
export const PROFILE_KEY = "twiggy-genie-auth-profile-v1";
export const SESSION_KEY = TOKEN_KEY;
export const CHAT_KEY = "twiggy-genie-demo-chat-v1";

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

/**
 * Renders the full app (providers + routes + layout) at a given in-memory route.
 * Pass `{ strict: true }` to mirror main.jsx, which wraps the app in StrictMode.
 */
export function renderApp(route = "/", { strict = false } = {}) {
  const tree = (
    <MemoryRouter initialEntries={[route]}>
      <ToastProvider>
        <CatalogProvider>
          <AuthProvider>
            <CartProvider>
              <App />
              <LocationProbe />
            </CartProvider>
          </AuthProvider>
        </CatalogProvider>
      </ToastProvider>
    </MemoryRouter>
  );
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

/** Creates a mock account, stores its bearer token and returns the session. */
export function seedSession(overrides = {}) {
  const account = createMockUser(overrides);
  localStorage.setItem(TOKEN_KEY, account.token);
  return { token: account.token, auth: `Bearer ${account.token}`, ...account };
}

/**
 * Seeds the signed-in mock user's profile. When called before seedSession (or
 * with no session), it creates a session with these details.
 */
export function seedProfile(patch = {}) {
  const existingToken = localStorage.getItem(TOKEN_KEY);
  if (existingToken) {
    // A session already exists — create a fresh seeded account so the profile
    // values are guaranteed to match the patch (common in older tests).
    return seedSession(patch);
  }
  return seedSession(patch);
}

/** Seeds the signed-in mock user's server-side cart with dish IDs and quantities. */
export function seedCart(_restaurantId, items, overrides = {}) {
  let token = localStorage.getItem(TOKEN_KEY);
  if (!token) token = seedSession(overrides).token;
  seedServerCart(
    token,
    items.map((item) => ({ dishId: item.dishId, qty: item.qty ?? item.quantity ?? 1 })),
  );
  return token;
}

export function currentLocation() {
  return document.querySelector('[data-testid="location"]')?.textContent ?? "";
}
