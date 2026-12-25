import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Ban,
  CheckCircle2,
  Clock,
  Info,
  MapPin,
  PackageCheck,
  ShieldAlert,
  ShoppingBag,
} from "lucide-react";
import { formatINR } from "../../utils/format";
import { cn } from "../../utils/cn";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { VegMark } from "../VegMark";

function dietOf(item) {
  const type = item?.vegType ?? item?.veg_type;
  if (type === "veg") return "veg";
  if (type === "egg") return "egg";
  return "nonveg";
}

function expiryLabel(expiresAt) {
  const time = Date.parse(expiresAt ?? "");
  if (!Number.isFinite(time)) return null;
  const remainingMs = time - Date.now();
  if (remainingMs <= 0) return null;
  const minutes = Math.max(1, Math.ceil(remainingMs / 60000));
  return `${minutes} min`;
}

/**
 * Order preview streamed by the agent. The confirmation id stays on the
 * server: the button calls POST /api/genie/confirm with the conversation id
 * only after the user explicitly confirms here (and approves totals > ₹2,000).
 */
export function PreviewCard({ preview, onConfirm, confirming = false, error = null }) {
  const approvalRequired = preview?.approvalRequired === true;
  const threshold = Number(preview?.approvalThreshold ?? 2000);
  const total = Number(preview?.totals?.total ?? 0);
  const [approved, setApproved] = useState(false);

  // A new preview always starts unapproved.
  useEffect(() => {
    setApproved(false);
  }, [preview?.expiresAt, preview?.totals?.total]);

  const expiresAt = Date.parse(preview?.expiresAt ?? "");
  const expired = Number.isFinite(expiresAt) && expiresAt <= Date.now();
  const remaining = expiryLabel(preview?.expiresAt);
  const restaurant = preview?.restaurant ?? {};
  const items = Array.isArray(preview?.items) ? preview.items : [];
  const totals = preview?.totals ?? {};
  const eta = preview?.eta ?? {};
  const itemCount = totals.itemCount ?? items.reduce((sum, item) => sum + Number(item.quantity ?? 0), 0);
  const canConfirm = !confirming && !expired && (!approvalRequired || approved);

  return (
    <div
      data-testid="genie-preview-card"
      className="overflow-hidden rounded-[1.4rem] border border-ink/[0.09] bg-cream shadow-[0_22px_46px_-34px_rgba(28,26,23,0.6)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink/[0.07] bg-ivory/75 px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <p className="eyebrow text-coral">Order preview</p>
          <p className="mt-1.5 font-display text-[1.3rem] font-medium leading-tight tracking-[-0.02em] text-ink">
            {restaurant.name ?? "Your order"}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-ink-mute">
            {restaurant.city && (
              <span className="inline-flex items-center gap-1">
                <MapPin size={12} aria-hidden="true" />
                {restaurant.city}
              </span>
            )}
            {Number.isFinite(Number(eta.prepMinutes)) && (
              <span className="inline-flex items-center gap-1">
                <Clock size={12} aria-hidden="true" />
                {eta.prepMinutes} min prep
                {eta.travelMinutes != null
                  ? ` · ${eta.travelMinutes} min travel`
                  : eta.needsAddress
                    ? " · travel ETA needs your location"
                    : ""}
              </span>
            )}
          </p>
        </div>
        <Badge tone="cream">
          {itemCount} {itemCount === 1 ? "item" : "items"}
        </Badge>
      </div>

      <div className="px-4 py-3.5 sm:px-5">
        <ul className="space-y-2.5">
          {items.map((item) => (
            <li
              key={item.dishId ?? item.name}
              className="flex items-start justify-between gap-3 text-[0.8125rem]"
            >
              <span className="flex min-w-0 items-start gap-1.5 text-ink-soft">
                <VegMark diet={dietOf(item)} size={13} className="mt-0.5" />
                <span className="min-w-0">
                  <span className="font-semibold text-ink">{item.quantity} ×</span> {item.name}
                  <span className="ml-1.5 whitespace-nowrap text-[0.6875rem] text-ink-mute">
                    {formatINR(item.unitPrice)} each
                  </span>
                </span>
              </span>
              <span className="shrink-0 text-[0.8125rem] font-semibold tabular-nums text-ink">
                {formatINR(item.lineTotal)}
              </span>
            </li>
          ))}
        </ul>

        <dl className="mt-3.5 space-y-1.5 border-t border-ink/[0.07] pt-3.5 text-[0.8125rem]">
          <div className="flex justify-between text-ink-soft">
            <dt>Item total</dt>
            <dd className="font-semibold tabular-nums text-ink">{formatINR(totals.subtotal)}</dd>
          </div>
          <div className="flex justify-between text-ink-soft">
            <dt>Delivery fee</dt>
            <dd className="font-semibold tabular-nums text-ink">
              {Number(totals.deliveryFee) === 0 ? "Free" : formatINR(totals.deliveryFee)}
            </dd>
          </div>
          <div className="flex justify-between text-ink-soft">
            <dt>Taxes (5%)</dt>
            <dd className="font-semibold tabular-nums text-ink">{formatINR(totals.taxes)}</dd>
          </div>
          <div className="flex items-baseline justify-between border-t border-ink/[0.08] pt-3 text-ink">
            <dt className="text-sm font-semibold">Total to pay</dt>
            <dd className="font-display text-[1.7rem] font-medium leading-none tracking-[-0.02em]">
              {formatINR(total)}
            </dd>
          </div>
        </dl>

        {approvalRequired && (
          <div
            role="note"
            className="mt-3.5 flex items-start gap-2.5 rounded-2xl border border-[#d9b36a]/50 bg-[#f6e7c8] px-3.5 py-3 text-xs leading-relaxed text-[#7a5416]"
          >
            <ShieldAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <p>
                <span className="font-bold">Above {formatINR(threshold)}.</span> This order needs
                your explicit approval before the backend will place it.
              </p>
              <label className="mt-2.5 flex cursor-pointer items-start gap-2 font-semibold text-[#5d3f10]">
                <input
                  type="checkbox"
                  checked={approved}
                  onChange={(event) => setApproved(event.target.checked)}
                  disabled={confirming || expired}
                  className="mt-0.5 h-4 w-4 accent-[#7a5416]"
                />
                I approve this total of {formatINR(total)} (above {formatINR(threshold)})
              </label>
            </div>
          </div>
        )}

        <div className="mt-3.5 flex items-start gap-2 rounded-2xl bg-ivory/70 px-3.5 py-2.5 text-[0.6875rem] leading-relaxed text-ink-mute">
          <Info size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            Preview only — nothing is placed yet. <span className="font-semibold text-ink">Confirm &amp; place order</span>{" "}
            sends your explicit confirmation to the backend, which re-checks the cart and places the
            order through the MCP <span className="font-mono">place_order</span> tool. Commerce is
            simulated; no payment is taken.
            {remaining && <> This preview expires in about {remaining}.</>}
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-3.5 flex items-start gap-2 rounded-2xl border border-coral/30 bg-coral-soft/50 px-3.5 py-2.5 text-xs leading-relaxed text-coral-deep"
          >
            <Ban size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            <p>{error.message ?? "The order could not be confirmed. Please try again."}</p>
          </div>
        )}

        {expired && (
          <div
            role="alert"
            className="mt-3.5 flex items-start gap-2 rounded-2xl border border-coral/30 bg-coral-soft/50 px-3.5 py-2.5 text-xs leading-relaxed text-coral-deep"
          >
            <Ban size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            <p>This preview has expired. Ask Genie to preview the order again.</p>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <Button
            size="sm"
            onClick={() => onConfirm?.({ approvedOverLimit: approvalRequired && approved })}
            disabled={!canConfirm}
          >
            {confirming ? "Placing order…" : "Confirm & place order"}
          </Button>
          <Link
            to="/checkout"
            className="ml-auto text-xs font-semibold text-ink-soft underline-offset-4 transition-colors hover:text-coral-deep hover:underline"
          >
            Edit cart at checkout
          </Link>
        </div>
      </div>
    </div>
  );
}

/** Confirmation result for an order the agent placed after explicit approval. */
export function PlacedCard({ placement }) {
  const order = placement?.order ?? {};
  return (
    <div
      data-testid="genie-placed-card"
      className="overflow-hidden rounded-[1.4rem] border border-moss/20 bg-sage/45 shadow-[0_22px_46px_-34px_rgba(28,26,23,0.5)]"
    >
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cream text-moss-deep">
            <CheckCircle2 size={19} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="eyebrow text-moss-deep">Order placed · simulated commerce</p>
            <p className="mt-1 font-display text-[1.3rem] font-medium leading-tight tracking-[-0.02em] text-ink">
              {order.id ?? "Order"}
            </p>
            <p className="mt-1 text-xs text-ink-soft">
              {order.restaurant?.name ? `${order.restaurant.name} · ` : ""}
              {order.status}
              {Number.isFinite(Number(order.total)) ? ` · ${formatINR(order.total)}` : ""}
            </p>
            <p className="mt-1 text-xs text-ink-soft">
              {placement?.notice ?? "Order placed in simulated commerce mode. No payment was taken."}
            </p>
          </div>
        </div>
        <Button
          to={`/track?order=${encodeURIComponent(order.id ?? "")}`}
          variant="ink"
          size="sm"
          className="shrink-0"
        >
          <PackageCheck size={14} aria-hidden="true" />
          Track this order
          <ArrowRight size={14} aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

/** Inline notice for preview invalidations and stream errors inside the thread. */
export function NoticeCard({ tone = "info", children }) {
  if (!children) return null;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2 rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed",
        tone === "error"
          ? "border-coral/30 bg-coral-soft/50 text-coral-deep"
          : "border-[#d9b36a]/50 bg-[#f6e7c8] text-[#7a5416]",
      )}
    >
      {tone === "error" ? (
        <Ban size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
      ) : (
        <ShoppingBag size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
      )}
      <p>{children}</p>
    </div>
  );
}
