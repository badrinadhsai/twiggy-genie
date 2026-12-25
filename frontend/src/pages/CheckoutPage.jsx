import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Bike,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  LocateFixed,
  Lock,
  MapPin,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { useToast } from "../context/ToastContext";
import { useUserLocation } from "../hooks/useUserLocation";
import { api } from "../services/api";
import { estimateOrderEta } from "../utils/eta";
import { DIET_LABELS, PRICE_BAND_LABELS } from "../utils/constants";
import { formatINR, priceRangeLabel } from "../utils/format";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { Modal } from "../components/ui/Modal";
import { OrderSuccessModal } from "../components/OrderSuccessModal";
import { SmartImage } from "../components/ui/Reveal";
import { QtyStepper } from "../components/QtyStepper";
import { VegMark } from "../components/VegMark";

function BillRow({ label, value, hint, dark = true }) {
  return (
    <div className={dark ? "flex items-baseline justify-between gap-3 text-cream/70" : "flex items-baseline justify-between gap-3 text-ink-soft"}>
      <span className="text-sm">
        {label}
        {hint && <span className="mt-0.5 block text-[0.6875rem] text-cream/40">{hint}</span>}
      </span>
      <span className={dark ? "text-sm font-semibold tabular-nums text-cream" : "text-sm font-semibold tabular-nums text-ink"}>
        {value}
      </span>
    </div>
  );
}

function timeLabel(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true }).format(date);
}

export default function CheckoutPage() {
  const navigate = useNavigate();
  const { profile, isSignedIn, isAuthLoading } = useAuth();
  const { totals, restaurant, itemCount, isCartLoading, increment, decrement, removeItem, clearCart, refreshCart, cartError } =
    useCart();
  const { push } = useToast();
  const [dialog, setDialog] = useState(null);
  const [preview, setPreview] = useState(null);
  const [previewStatus, setPreviewStatus] = useState("idle");
  const [previewError, setPreviewError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [placing, setPlacing] = useState(false);
  const [placeError, setPlaceError] = useState(null);
  const [placedOrder, setPlacedOrder] = useState(null);
  const placingRef = useRef(false);
  const { location, status: locationStatus, error: locationError, requestLocation } = useUserLocation();

  useEffect(() => {
    document.title = "Order preview — Twiggy Genie";
  }, []);

  const locationPayload = useMemo(
    () => (location ? { lat: Number(location.lat), lng: Number(location.lng) } : undefined),
    [location],
  );

  const loadPreview = useCallback(async () => {
    if (!isSignedIn || itemCount === 0) {
      setPreview(null);
      setPreviewStatus("idle");
      setPreviewError(null);
      return;
    }
    setPreviewStatus("loading");
    setPreviewError(null);
    try {
      const res = await api.previewOrder(locationPayload ? { location: locationPayload } : {});
      setPreview(res.preview);
      setPreviewStatus("ready");
    } catch (error) {
      setPreview(null);
      setPreviewError(error);
      setPreviewStatus("error");
    }
  }, [isSignedIn, itemCount, locationPayload, totals.total, restaurant?.id]);

  useEffect(() => {
    loadPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadPreview, reloadKey]);

  const closed = restaurant ? !restaurant.isOpen : false;
  const previewTotals = preview?.totals ?? totals;
  const approvalRequired = Boolean(preview?.approvalRequired);
  const approvalThreshold = preview?.approvalThreshold ?? 2000;

  const eta = preview?.eta
    ? {
        ...preview.eta,
        available:
          preview.eta.travelMinutes !== null && preview.eta.travelMinutes !== undefined && !preview.eta.needsAddress,
        speedKmh: preview.eta.speedKmh ?? 20,
        message: preview.eta.needsAddress
          ? "Travel ETA needs an address — share your location to add travel time."
          : preview.eta.travelMinutes === null
            ? "Travel ETA needs the restaurant's coordinates."
            : null,
      }
    : restaurant
      ? estimateOrderEta({
          dishes: totals.lines.map((line) => line.dish),
          restaurant,
          userLocation: location,
        })
      : null;

  const safeChange = (action) => {
    Promise.resolve(action()).catch((error) => {
      push({
        title: "Could not update your cart",
        description: error?.message ?? "Please try again.",
        icon: "info",
      });
    });
  };

  const confirmClear = async () => {
    try {
      await clearCart();
      setDialog(null);
      push({ title: "Cart cleared", description: "All items were removed from your cart.", icon: "trash" });
    } catch (error) {
      setDialog(null);
      push({ title: "Could not clear cart", description: error?.message ?? "Please try again.", icon: "info" });
    }
  };

  const openPlaceDialog = () => {
    setPlaceError(null);
    setDialog("confirm");
  };

  const handlePlace = async () => {
    if (!preview?.confirmationId || placingRef.current) return;
    placingRef.current = true;
    setPlacing(true);
    setPlaceError(null);
    try {
      const res = await api.placeOrder({
        confirmationId: preview.confirmationId,
        approvedOverLimit: approvalRequired,
        ...(locationPayload ? { location: locationPayload } : {}),
      });
      const order = res?.order;
      if (!order?.id) {
        throw new Error("Order confirmation was incomplete. Please check your order history before trying again.");
      }
      setDialog(null);
      setPreview(null);
      setPlacedOrder(order);
      refreshCart().catch(() => {});
    } catch (error) {
      setPlaceError(error);
      if (
        ["CONFIRMATION_CART_CHANGED", "CONFIRMATION_EXPIRED", "CONFIRMATION_USED", "INVALID_CONFIRMATION"].includes(
          error?.code,
        )
      ) {
        // Request a fresh preview/confirmation bound to the current cart.
        setReloadKey((value) => value + 1);
      }
    } finally {
      placingRef.current = false;
      setPlacing(false);
    }
  };

  if (isAuthLoading) {
    return (
      <section className="container-editorial flex min-h-[55vh] items-center justify-center py-20" role="status">
        <Loader2 size={26} className="animate-spin text-coral" aria-hidden="true" />
      </section>
    );
  }

  if (!isSignedIn) {
    return (
      <section className="container-editorial py-16 lg:py-24">
        <EmptyState
          as="h1"
          icon={Lock}
          title="Sign in to review your order"
          description="Carts and order previews belong to your Twiggy Genie account. Sign in or create an account to continue."
          className="mx-auto max-w-2xl"
          action={
            <div className="flex flex-col items-center gap-2.5 sm:flex-row">
              <Button to="/login" variant="ink">
                Sign in
              </Button>
              <Button to="/signup" variant="outline">
                Create an account
              </Button>
            </div>
          }
        />
      </section>
    );
  }

  return (
    <>
      {/* Header */}
      <section className="paper-warm border-b border-ink/[0.06]">
        <div className="container-editorial pb-10 pt-10 lg:pb-14 lg:pt-14">
          <Link
            to="/restaurants"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-soft transition-colors hover:text-coral-deep"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            Keep browsing
          </Link>
          <p className="eyebrow mt-6 flex items-center gap-2.5 text-coral">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
            Checkout · Order preview
          </p>
          <h1 className="display mt-5 max-w-3xl text-balance text-[clamp(2.8rem,5.6vw,4.5rem)] text-ink">
            One last look before the <em className="text-coral">kitchen.</em>
          </h1>
          <p className="mt-5 max-w-2xl text-pretty text-base leading-relaxed text-ink-soft">
            Review every item, fee, and delivery detail below before you place your order. Nothing
            is placed until you confirm, and no payment is charged.
          </p>
        </div>
      </section>

      {itemCount === 0 && !placedOrder ? (
        <section className="container-editorial py-16 lg:py-24">
          {isCartLoading ? (
            <div className="flex justify-center py-16" role="status">
              <Loader2 size={26} className="animate-spin text-coral" aria-hidden="true" />
            </div>
          ) : (
            <EmptyState
              icon={ShoppingBag}
              title="Your cart is empty"
              description="Add a dish or two from a menu — or let Genie suggest something — and your order preview will appear here."
              className="mx-auto max-w-2xl"
              action={
                <div className="flex flex-col items-center gap-2.5 sm:flex-row">
                  <Button to="/restaurants" variant="ink">
                    Browse restaurants
                  </Button>
                  <Button to="/genie" variant="outline">
                    Ask Genie
                  </Button>
                </div>
              }
            />
          )}
        </section>
      ) : (
        <section className="container-editorial pb-24 pt-8 lg:pb-28" aria-label="Order preview">
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22.5rem] lg:gap-8">
            {/* Left column */}
            <div className="space-y-5">
              {/* Delivery address */}
              <article className="rounded-[1.8rem] border border-ink/[0.07] bg-cream p-5 shadow-card sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  <p className="eyebrow text-coral">Deliver to</p>
                  <Link
                    to="/profile"
                    className="text-xs font-semibold text-ink-soft underline-offset-4 transition-colors hover:text-coral-deep hover:underline"
                  >
                    Edit in profile
                  </Link>
                </div>
                <div className="mt-4 flex items-start gap-3.5">
                  <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-coral-soft text-coral-deep">
                    <MapPin size={18} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                      {profile.name}
                      <Badge tone="ink-soft">Saved profile</Badge>
                    </p>
                    <p className="mt-1 max-w-xl text-[0.8125rem] leading-relaxed text-ink-soft">
                      {profile.address || "No delivery address saved yet."}
                    </p>
                    <p className="mt-1 text-xs text-ink-mute">
                      {profile.city}
                      {!profile.address && (
                        <>
                          {" "}·{" "}
                          <Link to="/profile" className="font-semibold text-coral-deep underline underline-offset-2">
                            add a delivery address
                          </Link>
                        </>
                      )}
                    </p>
                    {profile.diet !== "nonveg" && (
                      <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-sage/50 px-2.5 py-1 text-[0.6875rem] font-semibold text-moss-deep">
                        <ShieldCheck size={12} aria-hidden="true" />
                        {DIET_LABELS[profile.diet] ?? profile.diet} preferences active
                        {profile.allergens?.length > 0
                          ? ` · avoiding ${profile.allergens.join(", ")}`
                          : ""}
                      </p>
                    )}
                  </div>
                </div>
              </article>

              {/* Preview error / loading */}
              {previewStatus === "error" && (
                <div
                  role="alert"
                  className="flex flex-col gap-3 rounded-[1.5rem] border border-coral/25 bg-coral-soft/50 px-5 py-4 text-sm text-coral-deep sm:flex-row sm:items-center sm:justify-between"
                >
                  <p className="flex items-start gap-2.5">
                    <AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <span>
                      <span className="block font-bold">This order couldn&apos;t be prepared.</span>
                      {previewError?.message ?? "Please update your cart or preferences and try again."}
                    </span>
                  </p>
                  <Button variant="outline" size="sm" onClick={() => setReloadKey((value) => value + 1)}>
                    <RefreshCw size={14} aria-hidden="true" />
                    Retry preview
                  </Button>
                </div>
              )}

              {/* Items */}
              <article className="overflow-hidden rounded-[1.8rem] border border-ink/[0.07] bg-cream shadow-card">
                <div className="flex flex-wrap items-end justify-between gap-3 border-b border-ink/[0.07] px-5 py-5 sm:px-6">
                  <div>
                    <p className="eyebrow text-coral">From the kitchen</p>
                    <h2 className="mt-2 font-display text-[1.7rem] font-medium leading-none tracking-[-0.02em] text-ink">
                      {restaurant?.name}
                    </h2>
                    <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-mute">
                      <span className="inline-flex items-center gap-1">
                        <MapPin size={12} aria-hidden="true" />
                        {restaurant?.city} · {restaurant?.cuisine}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock size={12} aria-hidden="true" />
                        {restaurant?.hours}
                      </span>
                      <span>
                        {priceRangeLabel(restaurant?.price_band)}{" "}
                        {PRICE_BAND_LABELS[restaurant?.price_band] ?? ""}
                      </span>
                    </p>
                  </div>
                  <Link
                    to={`/restaurants/${restaurant?.slug}`}
                    className="text-xs font-semibold text-coral-deep underline-offset-4 transition-colors hover:text-ink hover:underline"
                  >
                    View full menu
                  </Link>
                </div>

                {closed && (
                  <div
                    role="status"
                    className="flex items-start gap-2.5 border-b border-coral/20 bg-coral-soft/60 px-5 py-3.5 text-[0.8125rem] leading-relaxed text-coral-deep sm:px-6"
                  >
                    <Info size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <p>
                      <span className="font-bold">{restaurant.name} is closed right now</span> (
                      {restaurant.hours}). Orders cannot be placed while the kitchen is closed.
                    </p>
                  </div>
                )}

                <ul className="divide-y divide-ink/[0.07] px-5 sm:px-6">
                  {totals.lines.map((line) => (
                    <li key={line.dishId} className="flex flex-wrap items-center gap-4 py-4 sm:flex-nowrap">
                      <SmartImage
                        src={line.dish.image}
                        alt={line.dish.name}
                        className="h-[4.25rem] w-[4.25rem] shrink-0 rounded-2xl object-cover"
                      />
                      <div className="min-w-0 flex-1 basis-40">
                        <p className="flex items-start gap-1.5 text-sm font-semibold leading-snug text-ink">
                          <VegMark diet={line.dish.diet} size={14} className="mt-0.5" />
                          <span>{line.dish.name}</span>
                        </p>
                        <p className="mt-1 text-xs text-ink-mute">
                          {formatINR(line.dish.price)} each · {DIET_LABELS[line.dish.diet] ?? "Dish"}
                          {line.dish.jainFriendly ? " · Jain-friendly" : ""}
                        </p>
                        <button
                          type="button"
                          onClick={() => safeChange(() => removeItem(line.dishId))}
                          aria-label={`Remove ${line.dish.name} from cart`}
                          className="mt-2 inline-flex items-center gap-1 text-[0.6875rem] font-semibold text-ink-mute transition-colors hover:text-coral-deep"
                        >
                          <Trash2 size={12} aria-hidden="true" />
                          Remove
                        </button>
                      </div>
                      <div className="flex items-center gap-4">
                        <QtyStepper
                          size="sm"
                          qty={line.qty}
                          itemName={line.dish.name}
                          onIncrement={() => safeChange(() => increment(line.dishId))}
                          onDecrement={() => safeChange(() => decrement(line.dishId))}
                        />
                        <span className="w-16 text-right text-sm font-bold tabular-nums text-ink">
                          {formatINR(line.lineTotal)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="flex items-center justify-between gap-3 border-t border-ink/[0.07] bg-ivory/60 px-5 py-4 sm:px-6">
                  <p className="text-xs text-ink-mute">
                    Quantities can be edited here or in the cart drawer. Any change invalidates the
                    current preview and asks for a fresh confirmation.
                  </p>
                  <Link
                    to="/restaurants"
                    className="shrink-0 text-xs font-semibold text-coral-deep underline-offset-4 transition-colors hover:text-ink hover:underline"
                  >
                    Add more dishes
                  </Link>
                </div>
              </article>

              <p className="flex items-start gap-2 px-1 text-xs leading-relaxed text-ink-mute">
                <ReceiptText size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                Billing rules: 5% tax rounded to the nearest rupee, delivery ₹39 (free at subtotal
                ₹499 or more), all prices in Indian Rupees. Totals above ₹2,000 need your explicit
                approval before placement.
              </p>
            </div>

            {/* Bill */}
            <aside className="lg:sticky lg:top-24">
              <div className="overflow-hidden rounded-[1.9rem] bg-ink p-6 text-cream shadow-float sm:p-7">
                <div className="flex items-center justify-between gap-3">
                  <p className="eyebrow text-coral-light">Order summary</p>
                  <Badge tone="outline-light">
                    {previewStatus === "ready" ? "Verified" : previewStatus === "loading" ? "Updating…" : "Cart totals"}
                  </Badge>
                </div>
                <p className="mt-4 font-display text-[2rem] font-medium leading-none tracking-[-0.025em] text-cream">
                  {formatINR(previewTotals.total)}
                </p>
                <p className="mt-1.5 text-xs text-cream/50">
                  {itemCount} {itemCount === 1 ? "item" : "items"} from {restaurant?.name}
                </p>

                <div className="mt-6 space-y-3 border-t border-cream/10 pt-5">
                  <BillRow label={`Item total (${itemCount})`} value={formatINR(previewTotals.subtotal)} />
                  <BillRow
                    label="Delivery fee"
                    hint={
                      previewTotals.amountForFreeDelivery > 0
                        ? `Add ${formatINR(previewTotals.amountForFreeDelivery)} more for free delivery`
                        : "Free delivery over ₹499 unlocked"
                    }
                    value={previewTotals.deliveryFee === 0 ? "Free" : formatINR(previewTotals.deliveryFee)}
                  />
                  <BillRow label="Taxes (5%)" value={formatINR(previewTotals.taxes)} />
                </div>

                <div className="mt-5 flex items-baseline justify-between gap-3 border-t border-cream/15 pt-5">
                  <span className="text-sm font-semibold text-cream">To pay</span>
                  <span className="font-display text-[2.3rem] font-medium leading-none tracking-[-0.025em] text-cream">
                    {formatINR(previewTotals.total)}
                  </span>
                </div>

                {approvalRequired && (
                  <div className="mt-4 rounded-2xl border border-amber-300/40 bg-[#f6e7c8]/15 px-3.5 py-3 text-xs leading-relaxed text-cream/90">
                    <span className="font-semibold text-cream">Above {formatINR(approvalThreshold)}.</span>{" "}
                    Please explicitly approve this total before placing the order.
                  </div>
                )}

                <div className="mt-5 rounded-2xl bg-cream/[0.06] px-3.5 py-3 text-xs leading-relaxed text-cream/70">
                  <div className="flex items-start gap-2.5">
                    <Bike size={15} className="mt-0.5 shrink-0 text-coral-light" aria-hidden="true" />
                    {eta?.available ? (
                      <span>
                        Estimated arrival in about{" "}
                        <span className="font-semibold text-cream">{eta.totalMinutes} min</span> —{" "}
                        {eta.prepMinutes} min prep + ~{eta.travelMinutes} min travel ·{" "}
                        {Number(eta.distanceKm).toFixed(1)} km estimate at ~{eta.speedKmh} km/h.
                      </span>
                    ) : (
                      <span>
                        <span className="font-semibold text-cream">{eta?.prepMinutes ?? 0} min prep</span>{" "}
                        · {eta?.message}
                      </span>
                    )}
                  </div>
                  {!location && (
                    <button
                      type="button"
                      onClick={requestLocation}
                      disabled={locationStatus === "requesting"}
                      className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-cream/25 px-3 py-1.5 text-[0.6875rem] font-semibold text-cream transition-colors hover:bg-cream/10 disabled:opacity-60"
                    >
                      <LocateFixed size={12} aria-hidden="true" />
                      {locationStatus === "requesting" ? "Locating…" : "Use my location for travel ETA"}
                    </button>
                  )}
                  {locationError && locationStatus !== "requesting" && (
                    <p className="mt-2 text-[0.6875rem] text-coral-light" role="status">
                      {locationError}
                    </p>
                  )}
                </div>

                {previewStatus === "ready" && preview?.confirmationId && (
                  <p className="mt-3 flex items-start gap-1.5 text-[0.625rem] leading-relaxed text-cream/45">
                    <ShieldCheck size={11} className="mt-0.5 shrink-0" aria-hidden="true" />
                    Price locked at {timeLabel(new Date())} and valid until{" "}
                    {timeLabel(preview.expiresAt)}.
                  </p>
                )}

                <Button
                  size="lg"
                  className="mt-5 w-full"
                  onClick={openPlaceDialog}
                  disabled={closed || previewStatus !== "ready" || !preview?.confirmationId || placing}
                >
                  {placing ? (
                    <>
                      <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                      Placing order…
                    </>
                  ) : (
                    <>
                      <Lock size={16} strokeWidth={2.2} aria-hidden="true" />
                      {approvalRequired
                        ? `Approve ${formatINR(previewTotals.total)} & place order`
                        : "Confirm & place order"}
                    </>
                  )}
                </Button>
                {closed && (
                  <p className="mt-2 text-center text-[0.6875rem] text-coral-light">
                    Disabled while the kitchen is closed.
                  </p>
                )}
                {previewStatus === "loading" && (
                  <p className="mt-2 flex items-center justify-center gap-1.5 text-center text-[0.6875rem] text-cream/55" role="status">
                    <Loader2 size={11} className="animate-spin" aria-hidden="true" />
                    Updating order summary…
                  </p>
                )}
                <p className="mt-3 text-center text-[0.6875rem] leading-relaxed text-cream/45">
                  No payment is charged. You can track and cancel eligible orders from your order
                  history.
                </p>

                <div className="mt-5 border-t border-cream/10 pt-4">
                  <button
                    type="button"
                    onClick={() => setDialog("clear")}
                    className="mx-auto flex items-center gap-1.5 text-xs font-semibold text-cream/55 transition-colors hover:text-coral-light"
                  >
                    <Trash2 size={13} aria-hidden="true" />
                    Clear cart
                  </button>
                </div>
              </div>

              {(previewError || cartError) && (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-2.5 rounded-[1.5rem] border border-coral/25 bg-coral-soft/50 px-4 py-3.5 text-xs leading-relaxed text-coral-deep"
                >
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <p>{previewError?.message ?? cartError?.message}</p>
                </div>
              )}

              <div className="mt-4 flex items-start gap-2.5 rounded-[1.5rem] border border-ink/[0.07] bg-cream/70 px-4 py-3.5 text-xs leading-relaxed text-ink-soft">
                <Info size={14} className="mt-0.5 shrink-0 text-coral" aria-hidden="true" />
                <p>
                  Your order is placed only after you confirm. Totals above{" "}
                  {formatINR(approvalThreshold)} require your explicit approval, and any cart edit
                  refreshes your summary automatically.
                </p>
              </div>
            </aside>
          </div>
        </section>
      )}

      {/* Confirm & place modal */}
      <Modal
        open={dialog === "confirm"}
        onClose={() => (!placing ? setDialog(null) : undefined)}
        title={approvalRequired ? "Approve this order total?" : "Place this order?"}
        description={
          approvalRequired
            ? `This order totals ${formatINR(previewTotals.total)}, which is above the ${formatINR(approvalThreshold)} approval threshold. Confirming approves this total and places your order.`
            : "We'll double-check your cart, dietary preferences, and restaurant availability before placing your order. No payment is charged."
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setDialog(null)} disabled={placing}>
              Back to preview
            </Button>
            <Button variant="primary" onClick={handlePlace} disabled={placing}>
              {placing ? (
                <>
                  <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                  Placing…
                </>
              ) : (
                <>
                  <CheckCircle2 size={15} aria-hidden="true" />
                  {approvalRequired ? "Approve & place order" : "Place order"}
                </>
              )}
            </Button>
          </>
        }
      >
        {placeError && (
          <p
            role="alert"
            className="mb-4 rounded-2xl border border-coral/25 bg-coral-soft/60 px-4 py-3 text-sm font-semibold text-coral-deep"
          >
            {placeError.code === "APPROVAL_REQUIRED"
              ? "Please explicitly approve this total to place the order."
              : placeError.message}
          </p>
        )}
        <div className="rounded-2xl border border-ink/[0.07] bg-ivory/70 px-4 py-3.5">
          <p className="eyebrow text-ink-mute">This order</p>
          <p className="mt-1.5 text-sm font-semibold text-ink">
            {restaurant?.name} · {itemCount} {itemCount === 1 ? "item" : "items"} ·{" "}
            {formatINR(previewTotals.total)}
          </p>
          <p className="mt-1 text-xs text-ink-mute">
            Deliver to {profile.address || profile.city} · {profile.name}
          </p>
        </div>

        <ul className="mt-4 space-y-3.5">
          {[
            {
              icon: ShieldCheck,
              tone: "text-moss",
              text: "Prices, taxes, delivery, and dietary preferences are verified for this exact cart.",
            },
            {
              icon: Lock,
              tone: "text-coral",
              text: approvalRequired
                ? `Your explicit approval covers the full ${formatINR(previewTotals.total)} total above ${formatINR(approvalThreshold)}.`
                : "Your order confirmation is valid once and expires automatically if unused.",
            },
            {
              icon: Info,
              tone: "text-ink-soft",
              text: "No payment is charged. You can follow order updates on the tracking page.",
            },
          ].map((row, index) => {
            const Icon = row.icon;
            return (
              <li key={index} className="flex items-start gap-3 text-sm leading-relaxed text-ink-soft">
                <Icon size={17} className={`mt-0.5 shrink-0 ${row.tone}`} aria-hidden="true" />
                <span>{row.text}</span>
              </li>
            );
          })}
        </ul>
      </Modal>

      {/* Clear cart confirm */}
      <Modal
        open={dialog === "clear"}
        onClose={() => setDialog(null)}
        title="Clear your cart?"
        description="This removes every item from your saved cart. It can't be undone."
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setDialog(null)}>
              Keep items
            </Button>
            <Button variant="primary" onClick={confirmClear}>
              <Trash2 size={15} aria-hidden="true" />
              Clear cart
            </Button>
          </>
        }
      />

      {/* Order confirmed success modal (shown ONLY after backend confirms placement) */}
      <OrderSuccessModal
        open={Boolean(placedOrder?.id)}
        order={placedOrder}
        onClose={() => setPlacedOrder(null)}
        onTrackOrder={() => {
          const id = placedOrder?.id ?? "";
          setPlacedOrder(null);
          navigate(`/track?order=${encodeURIComponent(id)}`);
        }}
        onContinueBrowsing={() => {
          setPlacedOrder(null);
          navigate("/restaurants");
        }}
      />
    </>
  );
}
