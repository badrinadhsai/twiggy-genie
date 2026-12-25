import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "./AuthContext";
import { ApiError, api } from "../services/api";
import { DISHES_BY_ID, RESTAURANTS_BY_ID } from "../services/catalogStore";
import {
  addItemToCart,
  computeCartTotals,
  decrementItemInCart,
  replaceDishInCart,
} from "../utils/cartMath";
import { normalizeDish, normalizeRestaurant } from "../utils/catalogNormalize";

/**
 * Server-backed cart (M2). Every cart belongs to the authenticated user and
 * all prices, totals and guardrails are calculated by the backend. The
 * context keeps the same surface the UI already uses (items, totals, lines,
 * add/increment/decrement/remove/replace/clear) plus the legacy `applyAction`
 * bridge used by the scripted-engine tests (the live Genie page changes the
 * cart only through the backend/MCP tools).
 */
const CartContext = createContext(null);

const EMPTY_TOTALS = {
  lines: [],
  itemCount: 0,
  subtotal: 0,
  deliveryFee: 0,
  taxes: 0,
  total: 0,
  amountForFreeDelivery: 0,
  approvalRequired: false,
  approvalThreshold: 2000,
};

export const EMPTY_CART = {
  restaurantId: null,
  restaurant: null,
  items: [],
  totals: EMPTY_TOTALS,
  cartSignature: "",
};

function decorateCart(raw) {
  if (!raw || !Array.isArray(raw.items)) return EMPTY_CART;
  const items = raw.items.map((item) => {
    const dish = normalizeDish(item.dish);
    const qty = Number(item.qty ?? item.quantity ?? 0);
    return {
      itemId: item.itemId ?? item.id,
      dishId: item.dishId ?? dish?.id,
      qty,
      quantity: qty,
      dish,
      lineTotal: Number(item.lineTotal ?? (dish ? dish.price * qty : 0)),
    };
  });
  const lines = items.map((item) => ({
    itemId: item.itemId,
    dishId: item.dishId,
    qty: item.qty,
    dish: item.dish,
    lineTotal: item.lineTotal,
  }));
  const serverTotals = raw.totals ?? {};
  const totals = {
    ...EMPTY_TOTALS,
    ...serverTotals,
    lines,
    approvalThreshold: serverTotals.approvalThreshold ?? 2000,
  };
  const restaurant = raw.restaurant ? normalizeRestaurant(raw.restaurant) : null;
  return {
    restaurantId: raw.restaurantId ?? restaurant?.id ?? null,
    restaurant,
    items,
    totals,
    cartSignature: raw.cartSignature ?? "",
  };
}

/**
 * Pure reducer kept for the legacy scripted-engine tests. Runtime carts are
 * persisted by the API; this reducer mirrors the cart rules in memory.
 */
export function cartReducer(state, action) {
  switch (action.type) {
    case "add": {
      const dish = DISHES_BY_ID[action.dishId];
      if (!dish) return state;
      const qty = Math.max(1, Math.floor(action.qty ?? 1));
      const restaurantId = action.restaurantId ?? dish.restaurantId;
      const baseItems = state.restaurantId === restaurantId ? state.items : [];
      const items = addItemToCart(baseItems, dish.id, qty).map((item) => ({
        ...item,
        qty: Math.min(item.qty, 20),
      }));
      return { restaurantId, items };
    }
    case "increment": {
      if (!state.items.some((item) => item.dishId === action.dishId)) return state;
      const by = Math.max(1, Math.floor(action.by ?? 1));
      return {
        ...state,
        items: state.items.map((item) =>
          item.dishId === action.dishId ? { ...item, qty: Math.min(item.qty + by, 20) } : item,
        ),
      };
    }
    case "decrement": {
      const items = decrementItemInCart(state.items, action.dishId);
      return items.length > 0 ? { ...state, items } : { restaurantId: null, items: [] };
    }
    case "remove": {
      const items = state.items.filter((item) => item.dishId !== action.dishId);
      return items.length > 0 ? { ...state, items } : { restaurantId: null, items: [] };
    }
    case "replaceCart": {
      const dish = DISHES_BY_ID[action.dishId];
      if (!dish) return state;
      const qty = Math.max(1, Math.min(20, Math.floor(action.qty ?? 1)));
      return { restaurantId: action.restaurantId ?? dish.restaurantId, items: [{ dishId: dish.id, qty }] };
    }
    case "replaceDish": {
      const target = DISHES_BY_ID[action.toDishId];
      const source = DISHES_BY_ID[action.fromDishId];
      if (!target || !source || target.restaurantId !== source.restaurantId) return state;
      const items = replaceDishInCart(state.items, source.id, target.id, action.qty);
      return items === state.items ? state : { ...state, items };
    }
    case "clearCart":
      return { restaurantId: null, items: [] };
    default:
      return state;
  }
}

export function CartProvider({ children }) {
  const { isSignedIn, isAuthLoading } = useAuth();
  const [cart, setCart] = useState(EMPTY_CART);
  const [isCartLoading, setIsCartLoading] = useState(false);
  const [cartError, setCartError] = useState(null);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const cartRef = useRef(cart);
  cartRef.current = cart;

  const applyResponse = useCallback((res) => {
    const next = decorateCart(res?.cart);
    cartRef.current = next;
    setCart(next);
    setCartError(null);
    return next;
  }, []);

  const refreshCart = useCallback(async () => {
    if (!isSignedIn) {
      cartRef.current = EMPTY_CART;
      setCart(EMPTY_CART);
      return EMPTY_CART;
    }
    setIsCartLoading(true);
    try {
      const res = await api.getCart();
      return applyResponse(res);
    } catch (error) {
      setCartError(error);
      throw error;
    } finally {
      setIsCartLoading(false);
    }
  }, [isSignedIn, applyResponse]);

  useEffect(() => {
    if (isAuthLoading) return;
    if (!isSignedIn) {
      cartRef.current = EMPTY_CART;
      setCart(EMPTY_CART);
      setCartError(null);
      setIsCartOpen(false);
      return;
    }
    refreshCart().catch(() => {
      /* cartError is set by refreshCart for the UI to show */
    });
  }, [isSignedIn, isAuthLoading, refreshCart]);

  const run = useCallback(
    async (operation) => {
      if (!isSignedIn) {
        throw new ApiError(401, "UNAUTHORIZED", "Sign in to your Twiggy Genie account to use the cart.");
      }
      setCartError(null);
      try {
        const res = await operation();
        return applyResponse(res);
      } catch (error) {
        setCartError(error);
        throw error;
      }
    },
    [isSignedIn, applyResponse],
  );

  const addItem = useCallback(
    (dish, qty = 1, options = {}) => {
      if (!dish?.id) return Promise.resolve(null);
      return run(() =>
        api.addCartItem({ dishId: dish.id, quantity: qty, replaceCart: Boolean(options.replaceCart) }),
      );
    },
    [run],
  );

  const replaceCart = useCallback(
    (dish, qty = 1) => {
      if (!dish?.id) return Promise.resolve(null);
      return run(() => api.addCartItem({ dishId: dish.id, quantity: qty, replaceCart: true }));
    },
    [run],
  );

  const patchLine = useCallback(
    async (dishId, nextQty) => {
      const item = cartRef.current.items.find((entry) => entry.dishId === dishId);
      if (!item) return cartRef.current;
      if (nextQty <= 0) {
        return run(() => api.removeCartItem(item.itemId));
      }
      return run(() => api.updateCartItem(item.itemId, nextQty));
    },
    [run],
  );

  const increment = useCallback(
    (dishId, by = 1) => {
      const item = cartRef.current.items.find((entry) => entry.dishId === dishId);
      if (!item) return Promise.resolve(cartRef.current);
      return patchLine(dishId, Math.min(20, item.qty + by));
    },
    [patchLine],
  );

  const decrement = useCallback(
    (dishId) => {
      const item = cartRef.current.items.find((entry) => entry.dishId === dishId);
      if (!item) return Promise.resolve(cartRef.current);
      return patchLine(dishId, item.qty - 1);
    },
    [patchLine],
  );

  const removeItem = useCallback(
    (dishId) => {
      const item = cartRef.current.items.find((entry) => entry.dishId === dishId);
      if (!item) return Promise.resolve(cartRef.current);
      return run(() => api.removeCartItem(item.itemId));
    },
    [run],
  );

  const clearCart = useCallback(() => run(() => api.clearCart()), [run]);

  const swapItem = useCallback(
    async (fromDishId, toDish, qty) => {
      if (!toDish?.id) return cartRef.current;
      const source = cartRef.current.items.find((entry) => entry.dishId === fromDishId);
      const moveQty = qty ?? source?.qty ?? 1;
      if (fromDishId === toDish.id) return cartRef.current;
      // Add the replacement first so a rejected dish (diet/allergen/closed) never removes the original.
      await run(() => api.addCartItem({ dishId: toDish.id, quantity: moveQty, replaceCart: false }));
      if (source && cartRef.current.items.some((entry) => entry.dishId === fromDishId)) {
        const latestSource = cartRef.current.items.find((entry) => entry.dishId === fromDishId);
        if (latestSource) await run(() => api.removeCartItem(latestSource.itemId));
      }
      return cartRef.current;
    },
    [run],
  );

  /** Applies legacy action objects (scripted-engine tests) through the cart API. */
  const applyAction = useCallback(
    async (action) => {
      if (!action?.type || !isSignedIn) return;
      try {
        switch (action.type) {
          case "add": {
            const current = cartRef.current;
            const dish = DISHES_BY_ID[action.dishId];
            if (!dish) return;
            const replace = Boolean(
              current.restaurantId && current.restaurantId !== (action.restaurantId ?? dish.restaurantId),
            );
            await run(() =>
              api.addCartItem({
                dishId: action.dishId,
                quantity: action.qty ?? 1,
                replaceCart: replace,
              }),
            );
            return;
          }
          case "increment": {
            const item = cartRef.current.items.find((entry) => entry.dishId === action.dishId);
            if (!item) return;
            await run(() => api.updateCartItem(item.itemId, Math.min(20, item.qty + (action.by ?? 1))));
            return;
          }
          case "decrement": {
            const item = cartRef.current.items.find((entry) => entry.dishId === action.dishId);
            if (!item) return;
            if (item.qty <= 1) await run(() => api.removeCartItem(item.itemId));
            else await run(() => api.updateCartItem(item.itemId, item.qty - 1));
            return;
          }
          case "remove": {
            const item = cartRef.current.items.find((entry) => entry.dishId === action.dishId);
            if (item) await run(() => api.removeCartItem(item.itemId));
            return;
          }
          case "replaceDish": {
            const source = cartRef.current.items.find((entry) => entry.dishId === action.fromDishId);
            if (!source || action.fromDishId === action.toDishId) return;
            const target = DISHES_BY_ID[action.toDishId];
            const sourceRestaurantId =
              source.dish?.restaurantId ??
              source.restaurantId ??
              DISHES_BY_ID[action.fromDishId]?.restaurantId;
            if (!target || target.restaurantId !== sourceRestaurantId) return;
            const moveQty = action.qty ?? source.qty;
            await run(() =>
              api.addCartItem({ dishId: target.id, quantity: moveQty, replaceCart: false }),
            );
            const latestSource = cartRef.current.items.find(
              (entry) => entry.dishId === action.fromDishId,
            );
            if (latestSource) await run(() => api.removeCartItem(latestSource.itemId));
            return;
          }
          case "replaceCart": {
            const dish = DISHES_BY_ID[action.dishId];
            if (!dish) return;
            await run(() =>
              api.addCartItem({
                dishId: dish.id,
                quantity: action.qty ?? 1,
                replaceCart: true,
              }),
            );
            return;
          }
          case "clearCart":
            await run(() => api.clearCart());
            return;
          default:
        }
      } catch {
        /* guardrail rejections (diet/allergen/closed) leave the cart untouched */
      }
    },
    [isSignedIn, run],
  );

  const openCart = useCallback(() => setIsCartOpen(true), []);
  const closeCart = useCallback(() => setIsCartOpen(false), []);

  const value = useMemo(() => {
    const totals = cart.totals ?? EMPTY_TOTALS;
    return {
      cart,
      items: cart.items,
      restaurant: cart.restaurant,
      totals,
      itemCount: totals.itemCount ?? 0,
      isCartOpen,
      isCartLoading,
      cartError,
      openCart,
      closeCart,
      refreshCart,
      addItem,
      increment,
      decrement,
      removeItem,
      replaceCart,
      swapItem,
      clearCart,
      applyAction,
    };
  }, [
    cart,
    isCartOpen,
    isCartLoading,
    cartError,
    openCart,
    closeCart,
    refreshCart,
    addItem,
    increment,
    decrement,
    removeItem,
    replaceCart,
    swapItem,
    clearCart,
    applyAction,
  ]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart must be used inside a CartProvider");
  return context;
}

// Keep reference for callers that only need restaurant lookups during rendering.
export { RESTAURANTS_BY_ID };
