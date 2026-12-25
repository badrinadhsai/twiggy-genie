import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { CheckCircle2, Clock, MapPin, ShoppingBag, Trash2, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { useLockBodyScroll } from "../hooks/useLockBodyScroll";
import { useUserLocation } from "../hooks/useUserLocation";
import { estimateOrderEta } from "../utils/eta";
import { formatINR } from "../utils/format";
import { FREE_DELIVERY_THRESHOLD } from "../utils/cartMath";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { EmptyState } from "./ui/EmptyState";
import { SmartImage } from "./ui/Reveal";
import { QtyStepper } from "./QtyStepper";
import { VegMark } from "./VegMark";

function BillRow({ label, value, strong = false }) {
  return (
    <div
      className={
        strong
          ? "flex items-baseline justify-between border-t border-ink/10 pt-3.5 text-ink"
          : "flex items-center justify-between text-ink-soft"
      }
    >
      <span className={strong ? "text-sm font-semibold" : "text-[0.8125rem]"}>{label}</span>
      <span
        className={
          strong
            ? "font-display text-2xl font-medium tracking-[-0.02em]"
            : "text-[0.8125rem] font-semibold tabular-nums text-ink"
        }
      >
        {value}
      </span>
    </div>
  );
}

/**
 * Slide-over cart. Opens from the navbar cart button or Genie cards.
 * Contents come from CartContext; pricing maths live in utils/cartMath.js.
 */
export function CartDrawer() {
  const { isSignedIn } = useAuth();
  const { isCartOpen, closeCart, totals, restaurant, itemCount, increment, decrement, removeItem, cartError } =
    useCart();

  const safeIncrement = (dishId) => {
    increment(dishId).catch(() => {});
  };
  const safeDecrement = (dishId) => {
    decrement(dishId).catch(() => {});
  };
  const safeRemove = (dishId) => {
    removeItem(dishId).catch(() => {});
  };
  const { location } = useUserLocation();
  const closeButtonRef = useRef(null);
  const restoreFocusRef = useRef(null);

  const eta = restaurant
    ? estimateOrderEta({
        dishes: totals.lines.map((line) => line.dish),
        restaurant,
        userLocation: location,
      })
    : null;

  useLockBodyScroll(isCartOpen);

  useEffect(() => {
    if (!isCartOpen) return undefined;
    restoreFocusRef.current = document.activeElement;
    const focusTimer = setTimeout(() => closeButtonRef.current?.focus(), 80);
    const handleKey = (event) => {
      if (event.key === "Escape") closeCart();
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener("keydown", handleKey);
      const previous = restoreFocusRef.current;
      if (previous instanceof HTMLElement && document.contains(previous)) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [isCartOpen, closeCart]);

  const progress = Math.min(100, Math.round((totals.subtotal / FREE_DELIVERY_THRESHOLD) * 100));

  return createPortal(
    <AnimatePresence>
      {isCartOpen && (
        <motion.div
          className="fixed inset-0 z-[80]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22 }}
        >
          <div
            className="absolute inset-0 bg-ink/55 backdrop-blur-[3px]"
            aria-hidden="true"
            onClick={closeCart}
          />
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label="Your cart"
            className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col overflow-hidden bg-cream shadow-float sm:rounded-l-[2rem]"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-ink/[0.07] px-5 pb-5 pt-6 sm:px-7">
              <div className="min-w-0">
                <p className="eyebrow text-coral">Your cart</p>
                <h2 className="mt-2 flex items-center gap-2.5 font-display text-[1.75rem] font-medium leading-none tracking-[-0.02em] text-ink">
                  {itemCount > 0 ? "Almost there" : "Nothing here yet"}
                  {itemCount > 0 && <Badge tone="coral-soft">{itemCount}</Badge>}
                </h2>
                {restaurant && (
                  <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-ink-soft">
                    <span className="font-semibold text-ink">{restaurant.name}</span>
                    <span className="inline-flex items-center gap-1 text-ink-mute">
                      <MapPin size={12} aria-hidden="true" />
                      {restaurant.city}
                    </span>
                    <span className="inline-flex items-center gap-1 text-ink-mute">
                      <Clock size={12} aria-hidden="true" />
                      {restaurant.cuisine}
                    </span>
                  </p>
                )}
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={closeCart}
                aria-label="Close cart"
                className="-mr-1 -mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-ink/[0.06] hover:text-ink"
              >
                <X size={19} aria-hidden="true" />
              </button>
            </div>

            {itemCount === 0 ? (
              <div className="flex flex-1 items-center justify-center overflow-y-auto px-6 py-10">
                <EmptyState
                  icon={ShoppingBag}
                  title="Your cart is empty"
                  description="Ask Genie for a suggestion or browse a menu — anything you add will wait for you right here."
                  className="w-full border-ink/10 bg-ivory/60"
                  action={
                    <div className="flex flex-col items-center gap-2.5 sm:flex-row">
                      {isSignedIn ? (
                        <Button to="/genie" onClick={closeCart}>
                          Talk to Genie
                        </Button>
                      ) : (
                        <Button to="/login" onClick={closeCart}>
                          Sign in to start a cart
                        </Button>
                      )}
                      <Button to="/restaurants" variant="outline" onClick={closeCart}>
                        Browse restaurants
                      </Button>
                    </div>
                  }
                />
              </div>
            ) : (
              <>
                {/* Free delivery meter */}
                <div className="border-b border-ink/[0.07] bg-ivory/60 px-5 py-4 sm:px-7">
                  <p className="flex items-center gap-2 text-xs font-semibold text-ink">
                    {totals.amountForFreeDelivery > 0 ? (
                      <>
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-coral-soft text-coral-deep">
                          <ShoppingBag size={11} aria-hidden="true" />
                        </span>
                        Add {formatINR(totals.amountForFreeDelivery)} more for free delivery
                      </>
                    ) : (
                      <>
                        <CheckCircle2 size={16} className="text-moss" aria-hidden="true" />
                        Free delivery unlocked
                      </>
                    )}
                  </p>
                  <div
                    className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-sand/70"
                    role="progressbar"
                    aria-label="Progress towards free delivery"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={progress}
                  >
                    <div
                      className="h-full rounded-full bg-coral transition-[width] duration-500"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  {eta && (
                    <p className="mt-3 text-[0.6875rem] leading-relaxed text-ink-mute">
                      {eta.available
                        ? `Estimated arrival ~${eta.totalMinutes} min (${eta.prepMinutes} min prep + ~${eta.travelMinutes} min travel, ${eta.distanceKm.toFixed(1)} km at an assumed ${eta.speedKmh} km/h — not live traffic).`
                        : `${eta.prepMinutes} min prep · ${eta.message}`}
                    </p>
                  )}
                  {restaurant && !restaurant.isOpen && (
                    <p className="mt-2 text-xs font-semibold text-coral-deep">
                      {restaurant.name} is closed right now ({restaurant.hours}) — ordering is paused.
                    </p>
                  )}
                </div>

                {/* Line items */}
                <ul className="flex-1 divide-y divide-ink/[0.07] overflow-y-auto px-5 sm:px-7">
                  {totals.lines.map((line) => (
                    <li key={line.dishId} className="flex gap-3.5 py-4">
                      <SmartImage
                        src={line.dish.image}
                        alt={line.dish.name}
                        className="h-[4.5rem] w-[4.5rem] shrink-0 rounded-2xl object-cover"
                      />
                      <div className="flex min-w-0 flex-1 flex-col">
                        <div className="flex items-start justify-between gap-2">
                          <p className="flex items-start gap-1.5 text-sm font-semibold leading-snug text-ink">
                            <VegMark diet={line.dish.diet} size={14} className="mt-0.5" />
                            <span>{line.dish.name}</span>
                          </p>
                          <button
                            type="button"
                            onClick={() => safeRemove(line.dishId)}
                            aria-label={`Remove ${line.dish.name} from cart`}
                            className="-mr-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-mute transition-colors hover:bg-coral-soft hover:text-coral-deep"
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        </div>
                        <p className="mt-0.5 text-xs text-ink-mute">
                          {formatINR(line.dish.price)} each
                        </p>
                        <div className="mt-auto flex items-center justify-between gap-2 pt-2.5">
                          <QtyStepper
                            size="sm"
                            qty={line.qty}
                            itemName={line.dish.name}
                            onIncrement={() => safeIncrement(line.dishId)}
                            onDecrement={() => safeDecrement(line.dishId)}
                          />
                          <span className="text-sm font-bold tabular-nums text-ink">
                            {formatINR(line.lineTotal)}
                          </span>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>

                {/* Bill + CTA */}
                <div className="border-t border-ink/[0.08] bg-ivory/70 px-5 pb-6 pt-4 sm:px-7">
                  <div className="space-y-2">
                    <BillRow label="Item total" value={formatINR(totals.subtotal)} />
                    <BillRow
                      label="Delivery fee"
                      value={totals.deliveryFee === 0 ? "Free" : formatINR(totals.deliveryFee)}
                    />
                    <BillRow label="Taxes (5%)" value={formatINR(totals.taxes)} />
                    <BillRow label="To pay" value={formatINR(totals.total)} strong />
                  </div>
                  {cartError && (
                    <p role="alert" className="mt-2.5 text-[0.6875rem] font-semibold leading-relaxed text-coral-deep">
                      {cartError.message}
                    </p>
                  )}
                  <p className="mt-2.5 text-[0.6875rem] leading-relaxed text-ink-mute">
                    Totals are calculated by the backend from live menu prices: delivery is ₹39 (free
                    over ₹499) plus 5% tax. No payment is taken — orders are simulated.
                  </p>
                  <div className="mt-4 space-y-2">
                    <Button to="/checkout" onClick={closeCart} size="lg" className="w-full">
                      Review order
                    </Button>
                    <Button variant="ghost" onClick={closeCart} className="w-full">
                      Keep browsing
                    </Button>
                  </div>
                </div>
              </>
            )}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
