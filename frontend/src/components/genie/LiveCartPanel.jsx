import { Link } from "react-router-dom";
import { ArrowUpRight, ShoppingBag, UserRound } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useCart } from "../../context/CartContext";
import { ALLERGEN_LABELS, DIET_LABELS } from "../../utils/constants";
import { formatINR } from "../../utils/format";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { VegMark } from "../VegMark";

/** Live cart summary shown in the Genie page's right rail. */
export function LiveCartSummary() {
  const { itemCount, totals, restaurant, openCart } = useCart();

  return (
    <section
      aria-label="Live cart summary"
      className="rounded-[1.75rem] border border-ink/[0.07] bg-cream p-5 shadow-card"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow text-coral">Live cart</p>
        <Badge tone={itemCount > 0 ? "coral-soft" : "ink-soft"}>
          {itemCount} {itemCount === 1 ? "item" : "items"}
        </Badge>
      </div>

      {itemCount === 0 ? (
        <div className="mt-4 rounded-2xl border border-dashed border-ink/12 bg-ivory/50 px-4 py-5 text-center">
          <span className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-full bg-coral-soft text-coral-deep">
            <ShoppingBag size={17} aria-hidden="true" />
          </span>
          <p className="mt-2.5 text-sm font-semibold text-ink">Your cart is empty</p>
          <p className="mt-1 text-xs leading-relaxed text-ink-mute">
            Add one of Genie&apos;s suggestions and the cart will update here as the conversation
            runs.
          </p>
        </div>
      ) : (
        <>
          <p className="mt-3 text-sm font-semibold text-ink">{restaurant?.name}</p>
          <p className="text-xs text-ink-mute">
            {restaurant?.city} · {restaurant?.cuisine} · {restaurant?.hours}
          </p>

          <ul className="mt-3.5 space-y-2 border-t border-ink/[0.07] pt-3.5">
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

          <dl className="mt-3.5 space-y-1.5 border-t border-ink/[0.07] pt-3.5 text-xs">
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

          {totals.total > 2000 && (
            <p className="mt-3 rounded-xl bg-[#f6e7c8] px-3 py-2 text-[0.6875rem] font-semibold leading-relaxed text-[#7a5416]">
              Above ₹2,000 — the backend will ask for your explicit approval before placing this order.
            </p>
          )}

          <div className="mt-4 flex flex-col gap-2">
            <Button size="sm" onClick={openCart} className="w-full">
              Open cart
            </Button>
            <Button to="/checkout" variant="ghost" size="sm" className="w-full">
              Go to order preview
            </Button>
          </div>
          <p className="mt-3 text-[0.625rem] leading-relaxed text-ink-mute">
            Your live cart, saved to your account by the backend. Genie&apos;s MCP tool calls go
            through the same API, which enforces diet, allergen and single-kitchen rules.
          </p>
        </>
      )}
    </section>
  );
}

/** Shows the signed-in profile snapshot the backend passes to the agent. */
export function ProfileSnapshot() {
  const { profile } = useAuth();
  const allergens =
    profile.allergens.length > 0
      ? profile.allergens.map((key) => ALLERGEN_LABELS[key] ?? key).join(", ")
      : "None listed";

  return (
    <section
      aria-label="Profile in play"
      className="rounded-[1.75rem] border border-ink/[0.07] bg-cream p-5 shadow-card"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow text-coral">In Genie&apos;s memory</p>
        <Badge tone="sage">{profile.name === "Guest" ? "Guest profile" : "Your profile"}</Badge>
      </div>

      <div className="mt-3.5 flex items-center gap-3">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-moss text-cream">
          <UserRound size={17} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink">{profile.name}</p>
          <p className="truncate text-xs text-ink-mute">{profile.city}</p>
        </div>
      </div>

      <dl className="mt-4 space-y-2 border-t border-ink/[0.07] pt-3.5 text-xs">
        <div className="flex items-start justify-between gap-3">
          <dt className="text-ink-mute">Diet</dt>
          <dd className="text-right font-semibold text-ink">{DIET_LABELS[profile.diet] ?? profile.diet}</dd>
        </div>
        <div className="flex items-start justify-between gap-3">
          <dt className="text-ink-mute">Keeping off the plate</dt>
          <dd className="text-right font-semibold text-ink">{allergens}</dd>
        </div>
        <div className="flex items-start justify-between gap-3">
          <dt className="text-ink-mute">Usual budget</dt>
          <dd className="text-right font-semibold text-ink">
            {profile.budget ? formatINR(profile.budget) : "Not set"}
          </dd>
        </div>
      </dl>

      <Link
        to="/profile"
        className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-coral-deep transition-colors hover:text-ink"
      >
        Edit your profile
        <ArrowUpRight size={13} aria-hidden="true" />
      </Link>
      <p className="mt-2 text-[0.625rem] leading-relaxed text-ink-mute">
        Profile fields are saved to your account. The backend passes them to Genie on every turn
        and enforces your diet and allergens on every cart change and order.
      </p>
    </section>
  );
}
