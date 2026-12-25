import { Link } from "react-router-dom";
import { ArrowUpRight, Leaf, MapPin, UtensilsCrossed } from "lucide-react";
import { PRICE_BAND_LABELS } from "../utils/constants";
import { formatINR, priceRangeLabel } from "../utils/format";
import { cn } from "../utils/cn";
import { Rating } from "./Rating";
import { SmartImage } from "./ui/Reveal";
import { Badge } from "./ui/Badge";

const CARD_FALLBACK_IMAGE = "/images/r-spice-card.webp";
const HERO_FALLBACK_IMAGE = "/images/r-spice-hero.webp";

function handleImageError(event, fallback) {
  const image = event.currentTarget;
  if (image.dataset.fallbackApplied === "true") return;
  image.dataset.fallbackApplied = "true";
  image.src = fallback;
}

function StatusBadge({ restaurant, tone = "cream" }) {
  if (!restaurant.isOpen) {
    return (
      <Badge tone="ink" dot>
        Closed now
      </Badge>
    );
  }
  return (
    <Badge tone={tone} dot>
      Open now
    </Badge>
  );
}

function PriceBandBadge({ restaurant }) {
  return (
    <Badge tone="cream">
      {priceRangeLabel(restaurant.price_band)} · {PRICE_BAND_LABELS[restaurant.price_band] ?? "Price band"}
    </Badge>
  );
}

/**
 * Restaurant card backed by the competition dataset.
 *  - "default": catalogue grid card used on the discovery page.
 *  - "hero": large editorial feature card (home page).
 *  - "wide": compact horizontal feature card (home page secondary features).
 *
 * Every visible value is a dataset field (name, city, cuisine, rating,
 * price_band, open_hours, is_open) or a clearly derived menu statistic
 * (dish count, lowest dish price, veg-friendly share, Jain options). Images
 * are presentation-only local fallbacks.
 */
export function RestaurantCard({ restaurant, variant = "default", className }) {
  const closed = !restaurant.isOpen;
  const menuHref = `/restaurants/${restaurant.slug}`;
  const menuLabel = closed
    ? `${restaurant.name} — currently closed, view menu`
    : `View ${restaurant.name} menu`;

  if (variant === "hero") {
    return (
      <article
        className={cn(
          "group relative isolate flex min-h-[27rem] flex-col justify-end overflow-hidden rounded-[2.25rem] bg-ink shadow-card lg:min-h-[34rem]",
          className,
        )}
      >
        <SmartImage
          src={restaurant.heroImage}
          alt=""
          onError={(event) => handleImageError(event, HERO_FALLBACK_IMAGE)}
          className={cn(
            "absolute inset-0 -z-20 h-full w-full object-cover transition-transform duration-[1100ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.05]",
            closed && "saturate-[0.65]",
          )}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-gradient-to-t from-ink via-ink/70 to-ink/5"
        />

        <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-5 sm:p-7">
          <StatusBadge restaurant={restaurant} />
          <PriceBandBadge restaurant={restaurant} />
        </div>

        <div className="relative p-6 sm:p-8 lg:p-10">
          <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-coral-light">
            <span>{restaurant.cuisine}</span>
            <span className="text-cream/35" aria-hidden="true">
              ·
            </span>
            <span className="text-cream/70">{restaurant.city}</span>
          </p>
          <h3 className="display mt-3 text-[clamp(2.1rem,4.2vw,3.3rem)] text-cream">{restaurant.name}</h3>

          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-cream/75">
            <Rating value={restaurant.rating} tone="dark" />
            <span className="hidden h-4 w-px bg-cream/20 sm:inline-block" aria-hidden="true" />
            <span className="font-semibold text-cream">
              {restaurant.dishCount} dishes
              <span className="ml-1.5 font-medium text-cream/60">
                · from {formatINR(restaurant.minDishPrice)}
              </span>
            </span>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {restaurant.isVegFriendly && (
              <Badge tone="sage" icon={Leaf}>
                Veg-friendly menu
              </Badge>
            )}
            {restaurant.hasJainOptions && <Badge tone="cream">Jain options</Badge>}
          </div>

          {closed && (
            <p className="mt-3 text-xs font-semibold text-coral-light">
              {restaurant.hours} — menu browsing only
            </p>
          )}

          <span className="mt-6 inline-flex h-11 items-center gap-2 rounded-full border border-cream/30 bg-cream/10 px-5 text-sm font-semibold text-cream backdrop-blur-sm transition-all duration-300 group-hover:border-cream group-hover:bg-cream group-hover:text-ink">
            Explore menu
            <ArrowUpRight
              size={16}
              aria-hidden="true"
              className="transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
            />
          </span>
        </div>

        <Link to={menuHref} aria-label={menuLabel} className="absolute inset-0 z-10 rounded-[2.25rem]" />
      </article>
    );
  }

  if (variant === "wide") {
    return (
      <article
        className={cn(
          "group relative flex overflow-hidden rounded-[1.75rem] border border-ink/[0.06] bg-cream shadow-card transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1 hover:shadow-lift",
          className,
        )}
      >
        <div className="relative w-[38%] shrink-0 overflow-hidden sm:w-[36%]">
          <SmartImage
            src={restaurant.image}
            alt=""
            onError={(event) => handleImageError(event, CARD_FALLBACK_IMAGE)}
            className={cn(
              "absolute inset-0 h-full w-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.06]",
              closed && "saturate-[0.7]",
            )}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            {closed ? (
              <Badge tone="ink" dot>
                Closed
              </Badge>
            ) : (
              <Badge tone="coral-soft" dot>
                Open now
              </Badge>
            )}
            {restaurant.isVegFriendly && (
              <Badge tone="sage" icon={Leaf}>
                Veg-friendly
              </Badge>
            )}
          </div>
          <h3 className="mt-2.5 font-display text-[1.45rem] font-medium leading-[1.1] tracking-[-0.02em] text-ink">
            {restaurant.name}
          </h3>
          <p className="mt-1 truncate text-xs text-ink-soft">{restaurant.cuisine}</p>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-mute">
            <Rating value={restaurant.rating} size="sm" />
            <span className="inline-flex items-center gap-1">
              <MapPin size={12} aria-hidden="true" />
              {restaurant.city}
            </span>
            <span className="inline-flex items-center gap-1">
              <UtensilsCrossed size={12} aria-hidden="true" />
              {restaurant.dishCount} dishes
            </span>
          </div>
          <p className="mt-auto pt-3 text-xs font-semibold text-coral-deep">
            {closed
              ? `${restaurant.hours} · closed now`
              : `${priceRangeLabel(restaurant.price_band)} ${PRICE_BAND_LABELS[restaurant.price_band]} · from ${formatINR(restaurant.minDishPrice)}`}
          </p>
        </div>
        <Link to={menuHref} aria-label={menuLabel} className="absolute inset-0 z-10 rounded-[1.75rem]" />
      </article>
    );
  }

  return (
    <article
      className={cn(
        "group relative flex h-full flex-col overflow-hidden rounded-[1.9rem] border border-ink/[0.06] bg-cream shadow-card transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1.5 hover:shadow-lift",
        className,
      )}
    >
      <div className="relative aspect-[16/10] overflow-hidden">
        <SmartImage
          src={restaurant.image}
          alt=""
          onError={(event) => handleImageError(event, CARD_FALLBACK_IMAGE)}
          className={cn(
            "h-full w-full transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.05]",
            closed && "saturate-[0.68]",
          )}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-ink/35 via-transparent to-transparent opacity-70"
        />
        <div className="absolute left-4 top-4 flex flex-wrap gap-2">
          <StatusBadge restaurant={restaurant} />
        </div>
        <div className="absolute right-4 top-4">
          <PriceBandBadge restaurant={restaurant} />
        </div>
        {restaurant.isVegFriendly && (
          <div className="absolute bottom-4 left-4">
            <Badge tone="sage" icon={Leaf}>
              Veg-friendly menu
            </Badge>
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <p className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-ink-mute">
            <MapPin size={13} aria-hidden="true" className="shrink-0" />
            <span className="truncate">{restaurant.city}</span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">{restaurant.cuisine}</span>
          </p>
          <Rating value={restaurant.rating} size="sm" />
        </div>

        <h3 className="mt-2.5 font-display text-[1.6rem] font-medium leading-[1.08] tracking-[-0.022em] text-ink">
          <Link
            to={menuHref}
            className="transition-colors duration-300 group-hover:text-coral-deep"
            aria-label={menuLabel}
          >
            {restaurant.name}
          </Link>
        </h3>
        <p className="mt-1.5 text-[0.8125rem] leading-relaxed text-ink-soft">
          {restaurant.dishCount} dishes · from {formatINR(restaurant.minDishPrice)}
          <span className="text-ink-mute"> · {restaurant.vegCount} veg</span>
        </p>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {restaurant.hasJainOptions && (
            <span className="rounded-full bg-sage/[0.14] px-2.5 py-1 text-[0.6875rem] font-semibold text-moss">
              {restaurant.jainCount} Jain-friendly
            </span>
          )}
          {restaurant.nonVegCount === 0 && (
            <span className="rounded-full bg-sand/60 px-2.5 py-1 text-[0.6875rem] font-semibold text-ink-soft">
              No non-veg dishes
            </span>
          )}
        </div>

        {closed && (
          <p className="mt-3 inline-flex w-fit items-center gap-1.5 rounded-full bg-coral-soft/70 px-3 py-1 text-[0.6875rem] font-semibold text-coral-deep">
            Closed now · {restaurant.hours}
          </p>
        )}

        <div className="mt-auto flex items-center justify-between gap-3 border-t border-ink/[0.07] pt-4 mt-5">
          <p className="text-xs text-ink-mute">
            <span className="font-bold text-ink">{priceRangeLabel(restaurant.price_band)}</span>{" "}
            {PRICE_BAND_LABELS[restaurant.price_band]}
          </p>
          <Link
            to={menuHref}
            tabIndex={-1}
            className="inline-flex items-center gap-1.5 text-[0.8125rem] font-semibold text-coral-deep transition-colors group-hover:text-ink"
          >
            View menu
            <ArrowUpRight
              size={15}
              aria-hidden="true"
              className="transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
            />
          </Link>
        </div>
      </div>
    </article>
  );
}
