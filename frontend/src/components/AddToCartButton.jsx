import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, ShoppingBag } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { useToast } from "../context/ToastContext";
import { RESTAURANTS_BY_ID } from "../services/catalogStore";
import { formatINR } from "../utils/format";
import { cn } from "../utils/cn";
import { QtyStepper } from "./QtyStepper";
import { VegMark } from "./VegMark";
import { SmartImage } from "./ui/Reveal";
import { Modal } from "./ui/Modal";
import { Button } from "./ui/Button";

/**
 * Add-to-cart control shared by menu cards, home cards and Genie suggestions.
 * - Requires a signed-in account: carts are persisted per user by the API.
 * - Turns into a quantity stepper once the dish is in the server cart.
 * - Respects closed restaurants (dataset `is_open`).
 * - Asks before replacing a cart from a different kitchen (single-restaurant cart).
 * - Surfaces backend guardrails (diet, allergens, closed kitchen, limits) as toasts.
 */
export function AddToCartButton({ dish, restaurant, size = "md", className }) {
  const cart = useCart();
  const { isSignedIn } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const [conflictOpen, setConflictOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const owner = restaurant ?? RESTAURANTS_BY_ID[dish.restaurantId] ?? null;
  const isClosed = owner ? !owner.isOpen : false;
  const line = cart.items.find((item) => item.dishId === dish.id);

  const showError = (error) => {
    let title = "Could not update your cart";
    if (error?.code === "DIET_RESTRICTION") title = "Not allowed by your diet preference";
    else if (error?.code === "ALLERGEN_RESTRICTION") title = "Contains one of your allergens";
    else if (error?.code === "RESTAURANT_CLOSED") title = "This kitchen is closed right now";
    else if (error?.code === "QUANTITY_LIMIT") title = "Quantity limit reached";
    else if (error?.code === "UNAUTHORIZED") title = "Sign in required";
    push({
      title,
      description: error?.message ?? "Please try again.",
      icon: "info",
    });
  };

  if (isClosed) {
    return (
      <button
        type="button"
        disabled
        title={`${owner.name} is closed right now (${owner.hours})`}
        className={cn(
          "inline-flex cursor-not-allowed items-center justify-center rounded-full border border-ink/10 bg-ink/[0.05] font-semibold text-ink-mute",
          size === "sm" ? "h-9 px-4 text-xs" : "h-11 px-5 text-sm",
          className,
        )}
      >
        Closed
      </button>
    );
  }

  const guard = (action) => {
    if (!isSignedIn) {
      push({
        title: "Sign in to start your cart",
        description: "Carts are saved to your Twiggy Genie account.",
        icon: "user",
      });
      navigate("/login");
      return;
    }
    setBusy(true);
    Promise.resolve(action())
      .catch(showError)
      .finally(() => setBusy(false));
  };

  if (line) {
    return (
      <QtyStepper
        qty={line.qty}
        itemName={dish.name}
        size={size === "sm" ? "sm" : "md"}
        onIncrement={() => guard(() => cart.increment(dish.id))}
        onDecrement={() => guard(() => cart.decrement(dish.id))}
        className={className}
      />
    );
  }

  const addNow = () => {
    if (!isSignedIn) {
      guard(() => Promise.resolve());
      return;
    }
    setBusy(true);
    cart
      .addItem(dish, 1)
      .then(() => {
        push({
          title: `${dish.name} added to cart`,
          description: `${owner?.name ?? "This kitchen"} · ${formatINR(dish.price)}`,
          icon: "bag",
        });
      })
      .catch(showError)
      .finally(() => setBusy(false));
  };

  const handleAdd = () => {
    if (!isSignedIn) {
      addNow();
      return;
    }
    if (cart.itemCount > 0 && cart.restaurant && cart.restaurant.id !== dish.restaurantId) {
      setConflictOpen(true);
      return;
    }
    addNow();
  };

  const replaceCart = () => {
    if (!isSignedIn) {
      setConflictOpen(false);
      navigate("/login");
      return;
    }
    setBusy(true);
    cart
      .replaceCart(dish, 1)
      .then(() => {
        setConflictOpen(false);
        push({
          title: "Fresh cart started",
          description: `${dish.name} from ${owner?.name ?? "this kitchen"} · ${formatINR(dish.price)}`,
          icon: "bag",
        });
      })
      .catch((error) => {
        setConflictOpen(false);
        showError(error);
      })
      .finally(() => setBusy(false));
  };

  return (
    <>
      <button
        type="button"
        onClick={handleAdd}
        disabled={busy}
        aria-label={`Add ${dish.name} to cart`}
        className={cn(
          "inline-flex select-none items-center justify-center gap-1.5 rounded-full bg-coral font-semibold tracking-[-0.01em] text-cream shadow-[0_10px_22px_-14px_rgba(217,85,43,0.9)] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 hover:bg-coral-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral active:scale-95 disabled:cursor-wait disabled:opacity-70",
          size === "sm" ? "h-9 px-4 text-xs" : "h-11 px-5 text-sm",
          className,
        )}
      >
        <Plus size={size === "sm" ? 14 : 16} strokeWidth={2.6} aria-hidden="true" />
        {busy ? "Adding…" : "Add"}
      </button>

      <Modal
        open={conflictOpen}
        onClose={() => setConflictOpen(false)}
        title="Start a fresh cart?"
        description="Your cart already has items from another kitchen. Twiggy Genie keeps one restaurant per order, so adding this dish would replace them."
        footer={
          <>
            <Button variant="outline" onClick={() => setConflictOpen(false)}>
              Keep current cart
            </Button>
            <Button variant="primary" onClick={replaceCart} disabled={busy}>
              Start fresh cart
            </Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-ink/[0.07] bg-ivory/70 p-4">
            <p className="eyebrow text-ink-mute">Current cart</p>
            <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-ink">
              <ShoppingBag size={14} aria-hidden="true" className="text-coral" />
              {cart.restaurant?.name ?? "Current kitchen"}
            </p>
            <ul className="mt-2 space-y-1 text-xs leading-relaxed text-ink-soft">
              {cart.totals.lines.slice(0, 3).map((item) => (
                <li key={item.dishId}>
                  {item.qty} × {item.dish.name}
                </li>
              ))}
              {cart.totals.lines.length > 3 && <li>+ {cart.totals.lines.length - 3} more</li>}
            </ul>
            <p className="mt-3 text-xs font-semibold text-ink">
              Total {formatINR(cart.totals.total)}
            </p>
          </div>
          <div className="rounded-2xl border border-coral/25 bg-coral/[0.05] p-4">
            <p className="eyebrow text-coral-deep">New item</p>
            <div className="mt-2.5 flex items-center gap-3">
              <SmartImage
                src={dish.image}
                alt=""
                className="h-14 w-14 shrink-0 rounded-xl object-cover"
              />
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-sm font-semibold leading-snug text-ink">
                  <VegMark diet={dish.diet} size={13} />
                  <span className="truncate">{dish.name}</span>
                </p>
                <p className="mt-0.5 truncate text-xs text-ink-soft">{owner?.name}</p>
                <p className="mt-0.5 text-xs font-semibold text-ink">{formatINR(dish.price)}</p>
              </div>
            </div>
          </div>
        </div>
      </Modal>
    </>
  );
}
