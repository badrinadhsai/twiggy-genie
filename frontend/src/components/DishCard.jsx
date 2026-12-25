import { Link } from "react-router-dom";
import { Clock, Leaf } from "lucide-react";
import { RESTAURANTS_BY_ID } from "../services/catalogStore";
import { ALLERGEN_LABELS, DIET_LABELS } from "../utils/constants";
import { formatINR } from "../utils/format";
import { cn } from "../utils/cn";
import { AddToCartButton } from "./AddToCartButton";
import { Rating } from "./Rating";
import { SpiceMeter } from "./SpiceMeter";
import { VegMark } from "./VegMark";
import { SmartImage } from "./ui/Reveal";
import { Badge } from "./ui/Badge";

export function allergenLine(dish) {
  if (!dish.allergens || dish.allergens.length === 0) return "No allergens listed";
  return `Contains ${dish.allergens.map((key) => ALLERGEN_LABELS[key] ?? key).join(", ")}`;
}

/**
 * Dish presentation used across menus, the home discovery strip and Genie chat.
 * Every value shown comes from the dataset record: name, price, rating, veg
 * type, spice level, Jain-friendly flag, allergens and preparation time. The
 * image is a presentation-only local fallback (the dataset has no images).
 * variant: "menu" (editorial card) | "compact" (row used inside chat cards)
 */
export function DishCard({ dish, variant = "menu", showRestaurant = false, className }) {
  const restaurant = RESTAURANTS_BY_ID[dish.restaurantId] ?? null;
  const closed = restaurant ? !restaurant.isOpen : false;
  const dietLabel = DIET_LABELS[dish.diet] ?? "Dish";

  if (variant === "compact") {
    return (
      <article
        className={cn(
          "flex items-center gap-3 rounded-2xl border border-ink/[0.07] bg-cream p-3 shadow-[0_14px_30px_-26px_rgba(28,26,23,0.5)] transition-colors hover:border-ink/15",
          className,
        )}
      >
        <SmartImage
          src={dish.image}
          alt={dish.name}
          className={cn("h-[4.5rem] w-[4.5rem] shrink-0 rounded-xl object-cover", closed && "saturate-[0.7]")}
        />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[0.625rem] font-bold uppercase tracking-[0.13em] text-ink-mute">
            <VegMark diet={dish.diet} size={13} />
            <span className="truncate">{restaurant?.name ?? dietLabel}</span>
          </p>
          <h4
            className="mt-1 truncate font-display text-[1.05rem] font-medium leading-tight tracking-[-0.015em] text-ink"
            title={dish.name}
          >
            {dish.name}
          </h4>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="text-sm font-bold tabular-nums text-ink">{formatINR(dish.price)}</span>
            <SpiceMeter level={dish.spice} showLabel={false} />
            <span className="inline-flex items-center gap-1 text-[0.6875rem] text-ink-mute">
              <Clock size={11} aria-hidden="true" />
              {dish.prepMinutes} min
            </span>
          </div>
        </div>
        <AddToCartButton dish={dish} restaurant={restaurant} size="sm" className="shrink-0" />
      </article>
    );
  }

  return (
    <article
      className={cn(
        "group flex h-full flex-col overflow-hidden rounded-[1.75rem] border border-ink/[0.06] bg-cream shadow-card transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1 hover:shadow-lift",
        className,
      )}
    >
      <div className="relative aspect-[4/3] overflow-hidden">
        <SmartImage
          src={dish.image}
          alt={dish.name}
          className={cn(
            "h-full w-full transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.045]",
            closed && "saturate-[0.7]",
          )}
        />
        <div className="absolute left-3.5 top-3.5 flex flex-wrap gap-2">
          {closed && (
            <Badge tone="ink" dot>
              Closed now
            </Badge>
          )}
          {dish.jainFriendly && (
            <Badge tone="sage" icon={Leaf}>
              Jain-friendly
            </Badge>
          )}
        </div>
        <div className="absolute right-3.5 top-3.5">
          <Badge tone="cream" icon={Clock}>
            {dish.prepMinutes} min prep
          </Badge>
        </div>
      </div>

      <div className="flex flex-1 flex-col p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <p className="flex min-w-0 items-center gap-2 text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-ink-mute">
            <VegMark diet={dish.diet} size={15} />
            <span className="truncate">{dietLabel}</span>
          </p>
          <SpiceMeter level={dish.spice} className="shrink-0" />
        </div>

        <h3 className="mt-2.5 font-display text-[1.42rem] font-medium leading-[1.12] tracking-[-0.02em] text-ink">
          {dish.name}
        </h3>

        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink-soft">
          <Rating value={dish.rating} size="sm" />
          <span className="text-ink-mute" aria-hidden="true">
            ·
          </span>
          <span>{dietLabel}</span>
          <span className="text-ink-mute" aria-hidden="true">
            ·
          </span>
          <span>{dish.jainFriendly ? "Jain-friendly" : "Not marked Jain-friendly"}</span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[0.6875rem] text-ink-mute">
          {showRestaurant && restaurant && (
            <>
              <Link
                to={`/restaurants/${restaurant.slug}`}
                className="link-underline font-semibold text-ink-soft hover:text-coral-deep"
              >
                {restaurant.name}
              </Link>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span>{allergenLine(dish)}</span>
        </div>
        {restaurant && !restaurant.isOpen && (
          <p className="mt-1.5 text-[0.6875rem] font-semibold text-coral-deep">
            {restaurant.name} is closed · {restaurant.hours}
          </p>
        )}

        <div className="mt-auto flex items-end justify-between gap-3 pt-5">
          <div>
            <p className="text-[0.625rem] font-bold uppercase tracking-[0.14em] text-ink-mute">Price</p>
            <p className="mt-0.5 font-display text-[1.6rem] font-medium leading-none tracking-[-0.02em] text-ink">
              {formatINR(dish.price)}
            </p>
          </div>
          <AddToCartButton dish={dish} restaurant={restaurant} />
        </div>
      </div>
    </article>
  );
}
