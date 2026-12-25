import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  Bike,
  Check,
  CheckCircle2,
  ChefHat,
  ClipboardList,
  Clock,
  Info,
  Loader2,
  MapPin,
  PackageCheck,
  RefreshCw,
  SkipForward,
  Wallet,
  XCircle,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useCatalog } from "../context/CatalogContext";
import { useToast } from "../context/ToastContext";
import { api } from "../services/api";
import { nextStage } from "../services/orderSimulator";
import { ORDER_STAGES } from "../utils/constants";
import { dishImage, normalizeRestaurant } from "../utils/catalogNormalize";
import { formatINR } from "../utils/format";
import { cn } from "../utils/cn";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { Modal } from "../components/ui/Modal";
import { VegMark } from "../components/VegMark";

const STATUS_META = {
  PLACED: {
    label: "Placed",
    tone: "coral-soft",
    headline: "Order placed.",
    sub: "We've received your order. The kitchen hasn't accepted it yet — you can still cancel at this stage.",
  },
  ACCEPTED: {
    label: "Accepted",
    tone: "sage",
    headline: "The kitchen accepted.",
    sub: "The kitchen has confirmed your order. You can still cancel until cooking starts.",
  },
  PREPARING: {
    label: "Preparing",
    tone: "amber",
    headline: "Cooking is underway.",
    sub: "Your food is being cooked fresh. Cancellation closes at this stage.",
  },
  OUT_FOR_DELIVERY: {
    label: "Out for delivery",
    tone: "coral",
    headline: "Out for delivery.",
    sub: "The simulated delivery partner is on the way. Sit tight — it's almost at your door.",
  },
  DELIVERED: {
    label: "Delivered",
    tone: "moss",
    headline: "Delivered. Enjoy every bite.",
    sub: "This simulated order has reached its final stage.",
  },
  CANCELLED: {
    label: "Cancelled",
    tone: "ink",
    headline: "Order cancelled.",
    sub: "No real order, kitchen, rider or payment was involved.",
  },
};

const STAGE_ICONS = {
  PLACED: ClipboardList,
  ACCEPTED: CheckCircle2,
  PREPARING: ChefHat,
  OUT_FOR_DELIVERY: Bike,
  DELIVERED: PackageCheck,
};

function timeLabel(value, fallback = "—") {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  return new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true }).format(date);
}

function StatusBadge({ status, size = "sm" }) {
  const meta = STATUS_META[status] ?? STATUS_META.PLACED;
  return (
    <Badge tone={meta.tone} size={size} dot>
      {meta.label}
    </Badge>
  );
}

function orderItemCount(order) {
  return (order.items ?? []).reduce((sum, item) => sum + (Number(item.quantity ?? item.qty) || 0), 0);
}

export default function TrackOrderPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { push } = useToast();
  const { isSignedIn, isAuthLoading } = useAuth();
  const { dishesById, restaurantsById } = useCatalog();
  const [orders, setOrders] = useState([]);
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    document.title = "Order tracking (simulated) — Twiggy Genie";
  }, []);

  useEffect(() => {
    if (isAuthLoading) return undefined;
    if (!isSignedIn) {
      setOrders([]);
      setStatus("idle");
      return undefined;
    }
    let cancelled = false;
    setStatus("loading");
    setError(null);
    api
      .listOrders()
      .then((payload) => {
        if (cancelled) return;
        setOrders(payload.data ?? []);
        setStatus("ready");
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err);
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [isSignedIn, isAuthLoading, reloadKey]);

  const requestedId = searchParams.get("order");
  const activeId = orders.some((order) => order.id === requestedId) ? requestedId : orders[0]?.id;
  const order = orders.find((entry) => entry.id === activeId) ?? null;

  const restaurant = useMemo(() => {
    if (!order) return null;
    const fromOrder = order.restaurant ? normalizeRestaurant(order.restaurant) : null;
    const fallback = restaurantsById[order.restaurantId] ? normalizeRestaurant(restaurantsById[order.restaurantId]) : null;
    if (!fromOrder) return fallback;
    return {
      ...fallback,
      ...fromOrder,
      slug: fromOrder.slug ?? fallback?.slug,
      city: fromOrder.city ?? fallback?.city,
      cuisine: fromOrder.cuisine ?? fallback?.cuisine,
      image: fallback?.image,
      heroImage: fallback?.heroImage,
      rating: fallback?.rating,
      hours: fallback?.hours,
      price_band: fallback?.price_band,
    };
  }, [order, restaurantsById]);

  const lines = useMemo(() => {
    if (!order) return [];
    return (order.items ?? []).map((item) => {
      const qty = Number(item.quantity ?? item.qty) || 0;
      const catalogDish = dishesById[item.dishId];
      const dish = {
        ...(catalogDish ?? {}),
        id: item.dishId,
        name: item.name ?? catalogDish?.name ?? "Dish",
        price: Number(item.unitPrice ?? item.unit_price ?? catalogDish?.price ?? 0),
        diet: item.vegType ?? item.veg_type ?? catalogDish?.diet ?? "veg",
        jainFriendly: item.jainFriendly ?? item.jain_friendly ?? catalogDish?.jainFriendly ?? false,
        image: catalogDish?.image ?? dishImage(item.name, item.vegType ?? "veg"),
      };
      return {
        dishId: item.dishId,
        qty,
        dish,
        lineTotal: Number(item.lineTotal ?? item.line_total ?? dish.price * qty),
      };
    });
  }, [order, dishesById]);

  const totals = useMemo(() => {
    if (!order) {
      return { lines: [], itemCount: 0, subtotal: 0, deliveryFee: 0, taxes: 0, total: 0 };
    }
    return {
      lines,
      itemCount: orderItemCount(order),
      subtotal: Number(order.subtotal ?? 0),
      deliveryFee: Number(order.deliveryFee ?? 0),
      taxes: Number(order.taxes ?? 0),
      total: Number(order.total ?? 0),
    };
  }, [order, lines]);

  const selectOrder = (id) => {
    setSearchParams({ order: id }, { replace: true });
  };

  const replaceOrder = (updated) => {
    setOrders((prev) => prev.map((entry) => (entry.id === updated.id ? updated : entry)));
  };

  const handleAdvance = async () => {
    if (!order || busy || !nextStage(order.status)) return;
    setBusy(true);
    try {
      const res = await api.simulateOrder(order.id);
      replaceOrder(res.order);
    } catch (err) {
      push({
        title: "Could not advance the simulation",
        description: err?.message ?? "Please refresh and try again.",
        icon: "info",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    if (!order || busy) return;
    setBusy(true);
    try {
      const res = await api.cancelOrder(order.id);
      replaceOrder(res.order);
      setCancelOpen(false);
      push({
        title: "Order cancelled",
        description: `${order.id} was cancelled. This is a simulated order — nothing real was affected.`,
        icon: "info",
      });
    } catch (err) {
      setCancelOpen(false);
      push({
        title: "Could not cancel the order",
        description: err?.message ?? "Only orders that are Placed or Accepted can be cancelled.",
        icon: "info",
      });
    } finally {
      setBusy(false);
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
          icon={ClipboardList}
          title="Sign in to track your orders"
          description="Orders belong to your Twiggy Genie account. Sign in to see your order history, advance the simulated kitchen or cancel while it's still early."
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

  const meta = order ? STATUS_META[order.status] ?? STATUS_META.PLACED : null;
  const currentIndex = order ? ORDER_STAGES.findIndex((entry) => entry.key === order.status) : -1;
  const canAdvance = order ? nextStage(order.status) !== null : false;
  const canCancel = order ? ["PLACED", "ACCEPTED"].includes(order.status) : false;

  const historyByStatus = {};
  for (const entry of order?.statusHistory ?? []) {
    historyByStatus[entry.status] = timeLabel(entry.at);
  }
  const placedLabel = timeLabel(order?.placedAt);
  const etaAt = order?.etaMinutes
    ? timeLabel(new Date(new Date(order.placedAt).getTime() + order.etaMinutes * 60000).toISOString())
    : null;

  const timelineSub = !order
    ? ""
    : order.status === "DELIVERED"
      ? `Delivered at ${historyByStatus.DELIVERED ?? timeLabel(order.deliveredAt)}. This simulated order has reached its final stage.`
      : order.status === "CANCELLED"
        ? `Cancelled at ${historyByStatus.CANCELLED ?? timeLabel(order.cancelledAt)}. No real order, kitchen or payment was involved.`
        : (ORDER_STAGES.find((entry) => entry.key === order.status)?.blurb ?? meta.sub);

  const helperNote = !order
    ? ""
    : canCancel
      ? "Cancel stays available while the order is Placed or Accepted — once cooking starts, it locks."
      : order.status === "CANCELLED"
        ? "Cancelled orders can't be advanced or cancelled again — place a new order to walk through the flow."
        : order.status === "DELIVERED"
          ? "Delivered is the final stage for this simulated order."
          : "Cancellation is closed from Preparing onwards — the kitchen is already cooking or the simulated rider is on the way.";

  return (
    <>
      {/* Header */}
      <section className="paper-warm border-b border-ink/[0.06]">
        <div className="container-editorial pb-12 pt-12 lg:pb-16 lg:pt-16">
          <p className="eyebrow flex items-center gap-2.5 text-coral">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
            Order tracking · simulated
          </p>
          <div className="mt-5 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl">
              <h1 className="display text-balance text-[clamp(2.8rem,5.6vw,4.5rem)] text-ink">
                From kitchen to doorstep, <em className="text-coral">step by step.</em>
              </h1>
              <p className="mt-5 max-w-2xl text-pretty text-base leading-relaxed text-ink-soft">
                Your placed orders live here. Advance one through the simulated kitchen or cancel it
                while it&apos;s still Placed or Accepted — status changes are saved by the backend,
                and nothing touches a real kitchen, rider or payment.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Badge tone="ink" size="md" dot>
                Simulated ordering &amp; tracking
              </Badge>
              <Badge tone="coral-outline" size="md">
                No real delivery partner
              </Badge>
            </div>
          </div>
        </div>
      </section>

      <section className="container-editorial pb-24 pt-8 lg:pb-28" aria-label="Simulated order tracking">
        {status === "loading" && orders.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-16 text-center" role="status">
            <Loader2 size={26} className="animate-spin text-coral" aria-hidden="true" />
            <p className="text-sm font-semibold text-ink-soft">Loading your orders…</p>
          </div>
        ) : status === "error" ? (
          <div
            role="alert"
            className="mx-auto flex max-w-xl flex-col items-center gap-3 rounded-[1.75rem] border border-coral/25 bg-coral-soft/40 px-6 py-10 text-center"
          >
            <AlertTriangle size={26} className="text-coral" aria-hidden="true" />
            <p className="font-display text-2xl font-medium text-ink">We couldn&apos;t load your orders</p>
            <p className="text-sm text-ink-soft">{error?.message ?? "The API did not respond."}</p>
            <Button variant="ink" onClick={() => setReloadKey((value) => value + 1)}>
              <RefreshCw size={15} aria-hidden="true" />
              Try again
            </Button>
          </div>
        ) : orders.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="No orders yet"
            description="Place a simulated order from checkout and it will appear here with its full status history."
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
        ) : (
          <>
            {/* Order picker */}
            <div role="group" aria-label="Choose an order" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {orders.map((entry) => {
                const entryRestaurant =
                  entry.restaurant?.name
                    ? entry.restaurant
                    : restaurantsById[entry.restaurantId] ?? { name: "Kitchen" };
                const selected = entry.id === order?.id;
                const entryCount = orderItemCount(entry);
                return (
                  <button
                    key={entry.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => selectOrder(entry.id)}
                    className={cn(
                      "rounded-[1.4rem] border p-4 text-left transition-all duration-300",
                      selected
                        ? "border-ink bg-cream shadow-lift ring-1 ring-ink"
                        : "border-ink/10 bg-cream/60 hover:-translate-y-0.5 hover:border-ink/25 hover:bg-cream",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[0.6875rem] font-semibold text-ink-mute">{entry.id}</span>
                      <StatusBadge status={entry.status} />
                    </div>
                    <p className="mt-2.5 font-display text-[1.2rem] font-medium leading-tight tracking-[-0.015em] text-ink">
                      {entryRestaurant.name}
                    </p>
                    <p className="mt-1 text-xs text-ink-mute">
                      {entryCount} {entryCount === 1 ? "item" : "items"} · placed {timeLabel(entry.placedAt)}
                    </p>
                  </button>
                );
              })}
            </div>

            {order && (
              <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22.5rem]">
                {/* Timeline */}
                <article className="rounded-[1.9rem] border border-ink/[0.07] bg-cream p-6 shadow-card sm:p-7">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="eyebrow text-coral">Order {order.id}</p>
                      <h2 className="mt-3 text-balance font-display text-[clamp(1.9rem,3.4vw,2.6rem)] font-medium leading-[1.05] tracking-[-0.025em] text-ink">
                        {meta.headline}
                      </h2>
                      <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-ink-soft">{timelineSub}</p>
                    </div>
                    <StatusBadge status={order.status} size="md" />
                  </div>

                  <dl className="mt-6 grid grid-cols-3 gap-px overflow-hidden rounded-2xl border border-ink/[0.07] bg-ink/[0.07]">
                    {[
                      {
                        label:
                          order.status === "DELIVERED"
                            ? "Delivered at"
                            : order.status === "CANCELLED"
                              ? "Cancelled at"
                              : "Estimated arrival",
                        value:
                          order.status === "DELIVERED"
                            ? (historyByStatus.DELIVERED ?? timeLabel(order.deliveredAt))
                            : order.status === "CANCELLED"
                              ? (historyByStatus.CANCELLED ?? timeLabel(order.cancelledAt))
                              : (etaAt ?? "At checkout"),
                      },
                      { label: "Placed at", value: placedLabel },
                      { label: "Items", value: `${totals.itemCount}` },
                    ].map((stat) => (
                      <div key={stat.label} className="bg-ivory/60 px-4 py-3.5">
                        <dt className="text-[0.625rem] font-bold uppercase tracking-[0.13em] text-ink-mute">
                          {stat.label}
                        </dt>
                        <dd className="mt-1.5 truncate font-display text-[1.25rem] font-medium leading-none tracking-[-0.015em] text-ink">
                          {stat.value}
                        </dd>
                      </div>
                    ))}
                  </dl>

                  {/* Stage timeline */}
                  <ol className="mt-8" aria-label="Order status timeline">
                    {ORDER_STAGES.map((entry, index) => {
                      const state =
                        order.status === "CANCELLED"
                          ? historyByStatus[entry.key]
                            ? "done"
                            : "upcoming"
                          : index < currentIndex
                            ? "done"
                            : index === currentIndex
                              ? "current"
                              : "upcoming";
                      const Icon = STAGE_ICONS[entry.key] ?? ClipboardList;
                      const time =
                        historyByStatus[entry.key] ??
                        (state === "current"
                          ? `In progress${etaAt ? ` · ETA ${etaAt}` : ""}`
                          : state === "done"
                            ? "Done"
                            : "Pending");
                      const isLast = index === ORDER_STAGES.length - 1;
                      return (
                        <li key={entry.key} className="flex gap-4" aria-current={state === "current" ? "step" : undefined}>
                          <div className="flex flex-col items-center">
                            <span
                              className={cn(
                                "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors duration-300",
                                state === "done" && "bg-moss text-cream",
                                state === "current" &&
                                  "bg-coral text-cream shadow-[0_0_0_5px_rgba(217,85,43,0.14)]",
                                state === "upcoming" && "border border-ink/12 bg-cream text-ink-mute/70",
                              )}
                            >
                              {state === "done" ? (
                                <Check size={17} strokeWidth={2.6} aria-hidden="true" />
                              ) : (
                                <Icon size={17} strokeWidth={2} aria-hidden="true" />
                              )}
                            </span>
                            {!isLast && (
                              <span
                                aria-hidden="true"
                                className={cn(
                                  "my-1 w-0.5 flex-1 rounded-full",
                                  state === "done" ? "bg-moss/50" : "bg-ink/10",
                                )}
                              />
                            )}
                          </div>
                          <div className={cn("min-w-0 flex-1", isLast ? "pb-1" : "pb-7")}>
                            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                              <p
                                className={cn(
                                  "font-display text-[1.25rem] font-medium leading-tight tracking-[-0.015em]",
                                  state === "upcoming" ? "text-ink-mute" : "text-ink",
                                )}
                              >
                                {entry.label}
                              </p>
                              <p
                                className={cn(
                                  "text-[0.6875rem] font-semibold tabular-nums",
                                  state === "current" ? "text-coral-deep" : "text-ink-mute",
                                )}
                              >
                                {time}
                              </p>
                            </div>
                            <p
                              className={cn(
                                "mt-1 text-[0.8125rem] leading-relaxed",
                                state === "upcoming" ? "text-ink-mute/70" : "text-ink-soft",
                              )}
                            >
                              {entry.blurb}
                            </p>
                          </div>
                        </li>
                      );
                    })}

                    {order.status === "CANCELLED" && (
                      <li className="flex gap-4">
                        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-coral text-cream">
                          <XCircle size={18} strokeWidth={2.2} aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1 pt-1">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                            <p className="font-display text-[1.25rem] font-medium leading-tight tracking-[-0.015em] text-ink">
                              Cancelled
                            </p>
                            <p className="text-[0.6875rem] font-semibold tabular-nums text-coral-deep">
                              {historyByStatus.CANCELLED ?? timeLabel(order.cancelledAt)}
                            </p>
                          </div>
                          <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-soft">
                            This simulated order was cancelled. No real order, kitchen or payment was involved.
                          </p>
                        </div>
                      </li>
                    )}
                  </ol>

                  {/* Controls */}
                  <div className="mt-8 border-t border-ink/[0.07] pt-6">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Button variant="ink" onClick={handleAdvance} disabled={!canAdvance || busy}>
                        {busy ? (
                          <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                        ) : (
                          <SkipForward size={15} aria-hidden="true" />
                        )}
                        Advance simulation
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => setCancelOpen(true)}
                        disabled={!canCancel || busy}
                        title={
                          canCancel
                            ? "Cancel this simulated order"
                            : "Only orders that are Placed or Accepted can be cancelled"
                        }
                      >
                        <XCircle size={15} aria-hidden="true" />
                        Cancel order
                      </Button>
                      <Button to="/restaurants" variant="ghost">
                        Order something else
                      </Button>
                    </div>
                    <p className="mt-3 text-xs leading-relaxed text-ink-mute">{helperNote}</p>
                  </div>

                  <div className="mt-5 flex items-start gap-2.5 rounded-2xl border border-amber-200/70 bg-[#f6e7c8]/70 px-4 py-3.5 text-xs leading-relaxed text-[#7a5416]">
                    <Info size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <p>
                      <span className="font-semibold">Simulated ordering and tracking.</span>{" "}
                      Advancing or cancelling calls the backend simulator and saves the new status
                      with timestamps. No real kitchen, delivery partner or payment is connected;
                      ETA values use preparation time plus a distance-based travel estimate, not live
                      traffic.
                    </p>
                  </div>
                </article>

                {/* Order details */}
                <aside className="space-y-5 lg:sticky lg:top-24">
                  <section className="rounded-[1.9rem] border border-ink/[0.07] bg-cream p-5 shadow-card sm:p-6">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="eyebrow text-coral">Order details</p>
                        <p className="mt-2 font-display text-[1.45rem] font-medium leading-tight tracking-[-0.02em] text-ink">
                          {restaurant?.name ?? "Kitchen"}
                        </p>
                        <p className="mt-0.5 text-xs text-ink-mute">
                          {restaurant?.city ?? ""} {restaurant?.cuisine ? `· ${restaurant.cuisine}` : ""}
                        </p>
                      </div>
                      <Badge tone="cream">Simulated</Badge>
                    </div>

                    <ul className="mt-4 space-y-2.5 border-t border-ink/[0.07] pt-4">
                      {totals.lines.map((line) => (
                        <li key={line.dishId} className="flex items-start justify-between gap-3 text-[0.8125rem]">
                          <span className="flex min-w-0 items-start gap-1.5 text-ink-soft">
                            <VegMark diet={line.dish.diet} size={13} className="mt-0.5" />
                            <span className="min-w-0">
                              <span className="font-semibold text-ink">{line.qty} ×</span> {line.dish.name}
                            </span>
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums text-ink">
                            {formatINR(line.lineTotal)}
                          </span>
                        </li>
                      ))}
                    </ul>

                    <dl className="mt-4 space-y-1.5 border-t border-ink/[0.07] pt-4 text-xs">
                      <div className="flex justify-between text-ink-soft">
                        <dt>Item total</dt>
                        <dd className="font-semibold tabular-nums text-ink">{formatINR(totals.subtotal)}</dd>
                      </div>
                      <div className="flex justify-between text-ink-soft">
                        <dt>Delivery fee</dt>
                        <dd className="font-semibold tabular-nums text-ink">
                          {totals.deliveryFee === 0 ? "Free" : formatINR(totals.deliveryFee)}
                        </dd>
                      </div>
                      <div className="flex justify-between text-ink-soft">
                        <dt>Taxes (5%)</dt>
                        <dd className="font-semibold tabular-nums text-ink">{formatINR(totals.taxes)}</dd>
                      </div>
                      <div className="flex items-baseline justify-between border-t border-ink/[0.08] pt-2.5 text-ink">
                        <dt className="text-sm font-semibold">Total</dt>
                        <dd className="font-display text-xl font-medium tracking-[-0.02em]">
                          {formatINR(totals.total)}
                        </dd>
                      </div>
                    </dl>
                  </section>

                  <section className="rounded-[1.9rem] border border-ink/[0.07] bg-cream p-5 shadow-card sm:p-6">
                    <p className="eyebrow text-coral">Delivery</p>
                    <dl className="mt-4 space-y-3.5 text-[0.8125rem]">
                      <div className="flex items-start gap-3">
                        <MapPin size={15} className="mt-0.5 shrink-0 text-coral" aria-hidden="true" />
                        <div>
                          <dt className="text-[0.625rem] font-bold uppercase tracking-[0.13em] text-ink-mute">
                            Delivery address
                          </dt>
                          <dd className="mt-1 leading-relaxed text-ink-soft">
                            {order.deliveryAddress || "Saved profile address"}
                          </dd>
                        </div>
                      </div>
                      <div className="flex items-start gap-3">
                        <Bike size={15} className="mt-0.5 shrink-0 text-coral" aria-hidden="true" />
                        <div>
                          <dt className="text-[0.625rem] font-bold uppercase tracking-[0.13em] text-ink-mute">
                            Delivery partner
                          </dt>
                          <dd className="mt-1 font-semibold text-ink">
                            {order.status === "OUT_FOR_DELIVERY" || order.status === "DELIVERED"
                              ? "Simulated delivery partner"
                              : "Not assigned (simulated order)"}
                          </dd>
                        </div>
                      </div>
                      <div className="flex items-start gap-3">
                        <Wallet size={15} className="mt-0.5 shrink-0 text-coral" aria-hidden="true" />
                        <div>
                          <dt className="text-[0.625rem] font-bold uppercase tracking-[0.13em] text-ink-mute">
                            Payment
                          </dt>
                          <dd className="mt-1 font-semibold text-ink">Not taken — simulated order</dd>
                        </div>
                      </div>
                      <div className="flex items-start gap-3">
                        <Clock size={15} className="mt-0.5 shrink-0 text-coral" aria-hidden="true" />
                        <div>
                          <dt className="text-[0.625rem] font-bold uppercase tracking-[0.13em] text-ink-mute">
                            Placed at
                          </dt>
                          <dd className="mt-1 font-semibold text-ink">{placedLabel}</dd>
                        </div>
                      </div>
                      {order.etaMinutes ? (
                        <div className="flex items-start gap-3">
                          <Clock size={15} className="mt-0.5 shrink-0 text-coral" aria-hidden="true" />
                          <div>
                            <dt className="text-[0.625rem] font-bold uppercase tracking-[0.13em] text-ink-mute">
                              ETA estimate
                            </dt>
                            <dd className="mt-1 font-semibold text-ink">
                              {order.etaMinutes} min
                              {order.travelMinutes !== null && order.travelMinutes !== undefined
                                ? ` (${order.etaMinutes - order.travelMinutes} min prep + ~${order.travelMinutes} min travel)`
                                : " (prep only)"}
                            </dd>
                          </div>
                        </div>
                      ) : null}
                    </dl>

                    {restaurant?.slug && (
                      <div className="mt-5 border-t border-ink/[0.07] pt-4">
                        <Link
                          to={`/restaurants/${restaurant.slug}`}
                          className="inline-flex w-full items-center justify-center rounded-full border border-ink/12 px-4 py-2.5 text-xs font-semibold text-ink-soft transition-colors hover:border-ink/30 hover:text-ink"
                        >
                          View {restaurant.name} menu
                        </Link>
                      </div>
                    )}
                    <p className="mt-3 text-[0.625rem] leading-relaxed text-ink-mute">
                      Status history, totals and ETA were persisted by the backend. No rider is
                      assigned and no payment exists.
                    </p>
                  </section>
                </aside>
              </div>
            )}
          </>
        )}
      </section>

      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel this order?"
        description={`Order ${order?.id} will be marked as cancelled by the backend. This is a simulated order — no kitchen, rider or payment is involved.`}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setCancelOpen(false)} disabled={busy}>
              Keep order
            </Button>
            <Button variant="ink" onClick={handleCancel} disabled={busy}>
              {busy ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <XCircle size={15} aria-hidden="true" />}
              Yes, cancel order
            </Button>
          </>
        }
      />
    </>
  );
}
