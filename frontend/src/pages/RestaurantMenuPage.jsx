import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Bike,
  Check,
  ChevronRight,
  Clock,
  IndianRupee,
  Info,
  Leaf,
  Loader2,
  LocateFixed,
  MapPin,
  RefreshCw,
  ShoppingBag,
  UtensilsCrossed,
} from "lucide-react";
import { api } from "../services/api";
import { normalizeDish, normalizeRestaurant } from "../utils/catalogNormalize";
import { useCart } from "../context/CartContext";
import { useUserLocation } from "../hooks/useUserLocation";
import { estimateOrderEta } from "../utils/eta";
import { PRICE_BAND_LABELS, VEG_TYPE_LABELS } from "../utils/constants";
import { formatINR, priceRangeLabel } from "../utils/format";
import { cn } from "../utils/cn";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { Reveal, SmartImage } from "../components/ui/Reveal";
import { Rating } from "../components/Rating";
import { DishCard } from "../components/DishCard";

const DIET_TABS = [
  { key: "all", label: "All dishes" },
  { key: "veg", label: VEG_TYPE_LABELS.veg },
  { key: "nonveg", label: VEG_TYPE_LABELS.nonveg },
  { key: "egg", label: VEG_TYPE_LABELS.egg },
];

export default function RestaurantMenuPage() {
  const { slug } = useParams();
  const [dietTab, setDietTab] = useState("all");
  const [jainOnly, setJainOnly] = useState(false);
  const [menuState, setMenuState] = useState({ status: "loading", restaurant: null, dishes: [], error: null });
  const [reloadKey, setReloadKey] = useState(0);
  const { itemCount, totals, openCart, restaurant: cartRestaurant } = useCart();
  const { location, status: locationStatus, error: locationError, requestLocation, clearLocation } =
    useUserLocation();

  const restaurant = menuState.restaurant;
  const dishes = menuState.dishes;

  useEffect(() => {
    let cancelled = false;
    setMenuState((prev) => ({ ...prev, status: "loading", error: null }));
    api
      .getMenu(slug)
      .then((payload) => {
        if (cancelled) return;
        setMenuState({
          status: "ready",
          restaurant: normalizeRestaurant(payload.restaurant),
          dishes: (payload.dishes ?? []).map(normalizeDish),
          error: null,
        });
      })
      .catch((error) => {
        if (cancelled) return;
        setMenuState({
          status: error?.status === 404 ? "notfound" : "error",
          restaurant: null,
          dishes: [],
          error,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [slug, reloadKey]);

  useEffect(() => {
    document.title = restaurant
      ? `${restaurant.name} — Menu · Twiggy Genie`
      : "Kitchen not found — Twiggy Genie";
  }, [restaurant]);

  useEffect(() => {
    setDietTab("all");
    setJainOnly(false);
  }, [slug]);
  const prepRange = useMemo(() => {
    if (dishes.length === 0) return { min: 0, max: 0 };
    let min = Infinity;
    let max = -Infinity;
    for (const dish of dishes) {
      min = Math.min(min, dish.prepMinutes);
      max = Math.max(max, dish.prepMinutes);
    }
    return { min, max };
  }, [dishes]);

  const eta = useMemo(
    () => (restaurant ? estimateOrderEta({ dishes, restaurant, userLocation: location }) : null),
    [dishes, restaurant, location],
  );

  // Dish-type tabs only reflect the dataset's `veg_type` values (veg / nonveg /
  // egg). The dataset has no dish categories, so none are invented here.
  const dietCounts = useMemo(() => {
    const counts = { all: dishes.length, veg: 0, nonveg: 0, egg: 0 };
    for (const dish of dishes) {
      if (counts[dish.diet] !== undefined) counts[dish.diet] += 1;
    }
    return counts;
  }, [dishes]);

  const visibleDishes = useMemo(
    () =>
      dishes.filter((dish) => {
        if (dietTab !== "all" && dish.diet !== dietTab) return false;
        if (jainOnly && !dish.jainFriendly) return false;
        return true;
      }),
    [dishes, dietTab, jainOnly],
  );

  if (menuState.status === "loading" && !restaurant) {
    return (
      <section className="container-editorial flex min-h-[55vh] flex-col items-center justify-center gap-3 py-20 text-center" role="status">
        <Loader2 size={28} className="animate-spin text-coral" aria-hidden="true" />
        <p className="text-sm font-semibold text-ink-soft">Loading the menu from the API…</p>
      </section>
    );
  }

  if (menuState.status === "error" && !restaurant) {
    return (
      <section className="container-editorial py-20 lg:py-28">
        <div role="alert" className="mx-auto flex max-w-2xl flex-col items-center gap-3 rounded-[1.75rem] border border-coral/25 bg-coral-soft/40 px-6 py-10 text-center">
          <AlertTriangle size={27} className="text-coral" aria-hidden="true" />
          <p className="font-display text-2xl font-medium text-ink">We couldn&apos;t load this menu</p>
          <p className="max-w-lg text-sm text-ink-soft">
            {menuState.error?.message ?? "The API did not respond."}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="ink" onClick={() => setReloadKey((value) => value + 1)}>
              <RefreshCw size={15} aria-hidden="true" />
              Try again
            </Button>
            <Button to="/restaurants" variant="outline">
              Back to restaurants
            </Button>
          </div>
        </div>
      </section>
    );
  }

  if (!restaurant) {
    return (
      <section className="container-editorial py-20 lg:py-28">
        <EmptyState
          icon={UtensilsCrossed}
          title="We couldn't find that kitchen"
          description="That restaurant isn't in the catalogue. Browse the restaurants served by the API and pick another table."
          className="mx-auto max-w-2xl"
          action={
            <Button to="/restaurants" variant="ink">
              <ArrowLeft size={16} aria-hidden="true" />
              Back to restaurants
            </Button>
          }
        />
      </section>
    );
  }

  const closed = !restaurant.isOpen;
  const cartFromHere = cartRestaurant?.id === restaurant.id && itemCount > 0;
  const cartElsewhere = cartRestaurant && cartRestaurant.id !== restaurant.id && itemCount > 0;
  const etaMessage = locationStatus === "requesting" ? "Getting your location…" : locationError;

  return (
    <>
      <div className="container-editorial pb-28 pt-6 md:pb-20 lg:pt-8">
        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-ink-mute">
          <Link to="/restaurants" className="transition-colors hover:text-coral-deep">
            Restaurants
          </Link>
          <ChevronRight size={13} aria-hidden="true" />
          <Link
            to={`/restaurants?cuisine=${encodeURIComponent(restaurant.cuisine)}`}
            className="transition-colors hover:text-coral-deep"
          >
            {restaurant.cuisine}
          </Link>
          <ChevronRight size={13} aria-hidden="true" />
          <span className="font-semibold text-ink" aria-current="page">
            {restaurant.name}
          </span>
        </nav>

        {/* Hero */}
        <header className="relative mt-4 overflow-hidden rounded-[2.25rem] bg-ink shadow-card">
          <div className="relative min-h-[24rem] w-full sm:min-h-[26rem] lg:min-h-[30rem]">
            <SmartImage
              src={restaurant.heroImage}
              alt={`${restaurant.name} — illustrative hero image`}
              priority
              className={cn("absolute inset-0 h-full w-full object-cover", closed && "saturate-[0.65]")}
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-ink via-ink/60 to-ink/10"
            />
            <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8 lg:p-11">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={closed ? "coral" : "cream"} dot>
                  {closed ? "Closed now" : "Open now"}
                </Badge>
                <Badge tone="outline-light">
                  {restaurant.id} · {restaurant.cuisine}
                </Badge>
                {restaurant.isVegFriendly && (
                  <Badge tone="sage" icon={Leaf}>
                    Veg-friendly menu
                  </Badge>
                )}
              </div>

              <h1 className="display mt-5 text-balance text-[clamp(2.5rem,5.4vw,4.4rem)] text-cream">
                {restaurant.name}
              </h1>
              <p className="mt-3 max-w-xl text-pretty text-[0.95rem] leading-relaxed text-cream/75 sm:text-base">
                {restaurant.cuisine} in {restaurant.city} · {restaurant.dishCount} dishes from{" "}
                {formatINR(restaurant.minDishPrice)}
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2.5 text-sm text-cream/80">
                <span className="inline-flex items-center rounded-full bg-cream px-3 py-1.5">
                  <Rating value={restaurant.rating} />
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MapPin size={14} aria-hidden="true" />
                  {restaurant.city}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock size={14} aria-hidden="true" />
                  {restaurant.hours}
                </span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-cream">
                  {priceRangeLabel(restaurant.price_band)}
                  <span className="font-medium text-cream/70">
                    · {PRICE_BAND_LABELS[restaurant.price_band] ?? "price band"}
                  </span>
                </span>
              </div>
            </div>
          </div>
        </header>

        {/* About + good to know */}
        <section className="mt-6 grid gap-5 lg:grid-cols-12" aria-label="About this kitchen">
          <div className="rounded-[1.9rem] border border-ink/[0.07] bg-cream p-6 shadow-card sm:p-7 lg:col-span-7">
            <p className="eyebrow text-coral">About this kitchen</p>
            <p className="mt-4 text-pretty text-[0.95rem] leading-relaxed text-ink-soft">
              {restaurant.description}
            </p>
            <ul className="mt-5 flex flex-wrap gap-2">
              {[
                `${restaurant.vegCount} vegetarian`,
                `${restaurant.nonVegCount} non-veg`,
                ...(restaurant.eggCount > 0 ? [`${restaurant.eggCount} egg`] : []),
                ...(restaurant.jainCount > 0 ? [`${restaurant.jainCount} Jain-friendly`] : []),
              ].map((label) => (
                <li
                  key={label}
                  className="inline-flex items-center gap-1.5 rounded-full border border-ink/10 bg-ivory/70 px-3 py-1.5 text-xs font-semibold text-ink-soft"
                >
                  <Check size={12} className="text-moss" aria-hidden="true" />
                  {label}
                </li>
              ))}
            </ul>
            <p className="mt-5 flex items-start gap-2 text-[0.6875rem] leading-relaxed text-ink-mute">
              <Info size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
              Kitchen notes are displayed as plain text only and never affect search, cart rules or
              Genie. Photos are illustrative.
            </p>
          </div>

          <div className="rounded-[1.9rem] border border-ink/[0.07] bg-cream p-6 shadow-card sm:p-7 lg:col-span-5">
            <p className="eyebrow text-coral">Good to know</p>
            <dl className="mt-4 divide-y divide-ink/[0.07]">
              {[
                {
                  icon: Clock,
                  label: "Opening hours",
                  value: restaurant.hours,
                  accent: closed,
                },
                {
                  icon: MapPin,
                  label: "Where",
                  value: `${restaurant.city}`,
                },
                {
                  icon: UtensilsCrossed,
                  label: "Cuisine",
                  value: restaurant.cuisine,
                },
                {
                  icon: IndianRupee,
                  label: "Price band",
                  value: `${priceRangeLabel(restaurant.price_band)} · ${PRICE_BAND_LABELS[restaurant.price_band] ?? "—"}`,
                },
                {
                  icon: Bike,
                  label: "Menu",
                  value: `${restaurant.dishCount} dishes · from ${formatINR(restaurant.minDishPrice)}`,
                },
                {
                  icon: Leaf,
                  label: "Veg-friendly",
                  value: restaurant.isVegFriendly
                    ? `Yes — ${restaurant.vegCount} of ${restaurant.dishCount} dishes are veg`
                    : `No — ${restaurant.vegCount} of ${restaurant.dishCount} dishes are veg`,
                },
              ].map((row) => {
                const Icon = row.icon;
                return (
                  <div key={row.label} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                    <dt className="flex items-center gap-2 text-[0.8125rem] text-ink-mute">
                      <Icon size={14} aria-hidden="true" className="shrink-0" />
                      {row.label}
                    </dt>
                    <dd
                      className={cn(
                        "text-right text-[0.8125rem] font-semibold",
                        row.accent ? "text-coral-deep" : "text-ink",
                      )}
                    >
                      {row.value}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
        </section>

        {/* ETA panel */}
        <section
          aria-label="Estimated delivery time"
          className="mt-5 rounded-[1.9rem] border border-ink/[0.07] bg-cream p-6 shadow-card sm:p-7"
        >
          <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
            <div className="max-w-2xl">
              <p className="eyebrow text-coral">Estimated delivery time</p>
              <h2 className="mt-3 font-display text-[1.6rem] font-medium leading-tight tracking-[-0.02em] text-ink">
                ETA = preparation time + estimated travel time
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed text-ink-soft">
                Dishes at {restaurant.name} take{" "}
                <span className="font-semibold text-ink">
                  {prepRange.min === prepRange.max ? `${prepRange.min} min` : `${prepRange.min}–${prepRange.max} min`}
                </span>{" "}
                to prepare. Travel time is added only when you share your location, using
                straight-line distance and an assumed{" "}
                {eta?.speedKmh ?? 20} km/h urban average — not live traffic or a routing engine.
              </p>
              <div className="mt-3 rounded-2xl border border-ink/[0.07] bg-ivory/70 px-4 py-3 text-[0.8125rem] leading-relaxed">
                {eta?.available ? (
                  <p className="text-ink-soft">
                    <span className="font-semibold text-ink">
                      About {eta.totalMinutes} min for a full order
                    </span>{" "}
                    — {eta.prepMinutes} min prep (longest dish) + ~{eta.travelMinutes} min travel ·{" "}
                    {eta.distanceKm.toFixed(1)} km from your shared location at ~{eta.speedKmh} km/h.
                  </p>
                ) : (
                  <p className="text-ink-soft">
                    <span className="font-semibold text-ink">
                      {eta?.prepMinutes ?? prepRange.max} min prep
                    </span>{" "}
                    · {eta?.message ?? "Travel ETA needs an address — share your location to add travel time."}
                  </p>
                )}
                {etaMessage && locationStatus !== "requesting" && (
                  <p className="mt-1.5 text-xs font-semibold text-coral-deep" role="status">
                    {etaMessage}
                  </p>
                )}
              </div>
            </div>

            <div className="flex shrink-0 flex-col items-stretch gap-2 lg:w-64">
              {location ? (
                <>
                  <p className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-sage/60 px-4 py-3 text-xs font-semibold text-moss-deep">
                    <LocateFixed size={14} aria-hidden="true" />
                    Location shared for this tab
                  </p>
                  <Button variant="ghost" size="sm" onClick={clearLocation}>
                    Clear shared location
                  </Button>
                </>
              ) : (
                <Button
                  variant="ink"
                  onClick={requestLocation}
                  disabled={locationStatus === "requesting"}
                >
                  <LocateFixed size={15} aria-hidden="true" />
                  {locationStatus === "requesting" ? "Locating…" : "Use my location for travel ETA"}
                </Button>
              )}
              <p className="text-[0.6875rem] leading-relaxed text-ink-mute">
                Optional and explicit: coordinates are only read when you press the button, kept for
                this browser tab, and never guessed from your saved profile.
              </p>
            </div>
          </div>
        </section>

        {/* Closed notice */}
        {closed && (
          <div
            role="status"
            className="mt-6 flex items-start gap-3 rounded-[1.5rem] border border-coral/25 bg-coral-soft/60 px-5 py-4 text-sm leading-relaxed text-coral-deep"
          >
            <Info size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <p>
              <span className="font-bold">{restaurant.name} is closed right now.</span>{" "}
              {restaurant.hours} — currently closed. You can browse the full menu, but dishes
              can&apos;t be added to your cart while the kitchen is closed.
            </p>
          </div>
        )}

        {/* Menu */}
        <section className="mt-12" aria-labelledby="menu-heading">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="eyebrow text-coral">The menu</p>
              <h2 id="menu-heading" className="display mt-3 text-[clamp(2.1rem,4vw,3rem)] text-ink">
                What&apos;s cooking at <em>{restaurant.name}</em>
              </h2>
              <p className="mt-3 text-sm text-ink-soft">
                {visibleDishes.length} of {dishes.length} {dishes.length === 1 ? "dish" : "dishes"}
                {dietTab !== "all" && (
                  <>
                    {" "}
                    · <span className="font-semibold text-ink">{VEG_TYPE_LABELS[dietTab]}</span>
                  </>
                )}
                {jainOnly && " · Jain-friendly only"}
              </p>
            </div>

            <button
              type="button"
              aria-pressed={jainOnly}
              onClick={() => setJainOnly((value) => !value)}
              className={cn(
                "inline-flex h-11 w-fit items-center gap-2 rounded-full border px-4 text-[0.8125rem] font-semibold transition-all duration-300",
                jainOnly
                  ? "border-moss bg-sage text-moss-deep"
                  : "border-ink/12 bg-cream/70 text-ink-soft hover:border-moss/40 hover:text-moss-deep",
              )}
            >
              <Leaf size={15} aria-hidden="true" />
              Jain-friendly only
              <span
                className={cn(
                  "relative ml-1 inline-flex h-5 w-9 items-center rounded-full transition-colors",
                  jainOnly ? "bg-moss" : "bg-ink/15",
                )}
                aria-hidden="true"
              >
                <span
                  className={cn(
                    "inline-block h-4 w-4 rounded-full bg-cream shadow transition-transform",
                    jainOnly ? "translate-x-[1.15rem]" : "translate-x-0.5",
                  )}
                />
              </span>
            </button>
          </div>

          {/* Dish-type tabs (dataset veg_type — the dataset has no dish categories) */}
          <div
            role="group"
            aria-label="Filter menu by dish type"
            className="no-scrollbar -mx-5 mt-7 flex gap-2 overflow-x-auto px-5 pb-1 sm:mx-0 sm:flex-wrap sm:px-0"
          >
            {DIET_TABS.map((tab) => {
              const count = dietCounts[tab.key] ?? 0;
              const active = dietTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDietTab(tab.key)}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-4 py-2.5 text-[0.8125rem] font-semibold transition-all duration-300",
                    active
                      ? "border-ink bg-ink text-cream shadow-[0_12px_24px_-16px_rgba(28,26,23,0.7)]"
                      : "border-ink/12 bg-cream/70 text-ink-soft hover:border-ink/30 hover:text-ink",
                  )}
                >
                  {tab.label}
                  <span
                    className={cn(
                      "text-[0.6875rem] font-bold tabular-nums",
                      active ? "text-cream/60" : "text-ink-mute",
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Cart hints */}
          {cartFromHere && (
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-moss/20 bg-sage/50 px-4 py-3 text-sm text-moss-deep">
              <p className="flex items-center gap-2 font-semibold">
                <ShoppingBag size={15} aria-hidden="true" />
                {itemCount} {itemCount === 1 ? "item" : "items"} from {restaurant.name} in your cart ·{" "}
                {formatINR(totals.total)}
              </p>
              <button
                type="button"
                onClick={openCart}
                className="inline-flex items-center gap-1.5 text-[0.8125rem] font-bold underline-offset-4 hover:underline"
              >
                View cart
                <ArrowUpRight size={14} aria-hidden="true" />
              </button>
            </div>
          )}
          {cartElsewhere && (
            <div className="mt-6 flex items-start gap-2.5 rounded-2xl border border-ink/[0.08] bg-cream/70 px-4 py-3 text-[0.8125rem] leading-relaxed text-ink-soft">
              <Info size={15} className="mt-0.5 shrink-0 text-coral" aria-hidden="true" />
              <p>
                Your cart currently has items from{" "}
                <span className="font-semibold text-ink">{cartRestaurant.name}</span>. Adding a dish
                from {restaurant.name} will ask before starting a fresh cart — one kitchen per order.
              </p>
            </div>
          )}

          {visibleDishes.length === 0 ? (
            <EmptyState
              className="mt-8"
              icon={UtensilsCrossed}
              title="No dishes match these filters"
              description={`${restaurant.name} has ${dishes.length} dishes, but none match this combination of dish type and Jain-friendly filter. Try another tab or switch the Jain-friendly filter off.`}
              action={
                <Button
                  variant="ink"
                  onClick={() => {
                    setDietTab("all");
                    setJainOnly(false);
                  }}
                >
                  Show the full menu
                </Button>
              }
            />
          ) : (
            <ul className="mt-8 grid gap-6 md:grid-cols-2 xl:grid-cols-3">
              {visibleDishes.map((dish, index) => (
                <li key={dish.id}>
                  <Reveal delay={Math.min(index, 5) * 0.04} y={18} className="h-full">
                    <DishCard dish={dish} restaurant={restaurant} className="h-full" />
                  </Reveal>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-10 flex flex-col items-start justify-between gap-4 rounded-[1.75rem] border border-dashed border-ink/15 px-5 py-4 sm:flex-row sm:items-center">
            <p className="text-[0.8125rem] leading-relaxed text-ink-soft">
              <span className="font-semibold text-ink">Want a second opinion?</span> Ask Genie to
              shortlist dishes here by spice, budget, diet or allergens.
            </p>
            <Button to="/genie" size="sm" className="shrink-0">
              Ask Genie
            </Button>
          </div>
        </section>
      </div>

      {/* Sticky mobile cart bar */}
      {itemCount > 0 && (
        <div className="fixed inset-x-4 bottom-4 z-40 md:hidden">
          <button
            type="button"
            onClick={openCart}
            className="flex w-full items-center justify-between gap-3 rounded-full bg-ink py-2 pl-5 pr-2 text-left text-cream shadow-float transition-transform active:scale-[0.99]"
          >
            <span className="min-w-0">
              <span className="block text-sm font-semibold leading-tight">
                {itemCount} {itemCount === 1 ? "item" : "items"} · {formatINR(totals.total)}
              </span>
              <span className="block truncate text-[0.6875rem] text-cream/60">
                {cartRestaurant?.name ?? "Your cart"}
              </span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-coral px-4 py-2.5 text-xs font-bold text-cream">
              View cart
              <ArrowUpRight size={13} aria-hidden="true" />
            </span>
          </button>
        </div>
      )}
    </>
  );
}
