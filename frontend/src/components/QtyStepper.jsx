import { cn } from "../utils/cn";
import { Minus, Plus } from "lucide-react";

/** Compact − / + stepper used on dish cards, cart lines and chat cards. */
export function QtyStepper({
  qty,
  onIncrement,
  onDecrement,
  itemName = "item",
  size = "md",
  className,
}) {
  const small = size === "sm";
  const buttonClass = cn(
    "inline-flex items-center justify-center rounded-full text-ink transition-colors hover:bg-coral hover:text-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral active:scale-95 disabled:opacity-40",
    small ? "h-7 w-7" : "h-8 w-8",
  );
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border border-coral/30 bg-coral/[0.08] p-0.5",
        className,
      )}
      role="group"
      aria-label={`Quantity for ${itemName}`}
    >
      <button
        type="button"
        className={buttonClass}
        onClick={onDecrement}
        aria-label={qty <= 1 ? `Remove ${itemName} from cart` : `Decrease quantity of ${itemName}`}
      >
        <Minus size={small ? 13 : 15} strokeWidth={2.6} aria-hidden="true" />
      </button>
      <span
        className={cn(
          "min-w-6 text-center font-bold tabular-nums text-coral-deep",
          small ? "text-xs" : "text-sm",
        )}
        aria-live="polite"
        aria-label={`${qty} in cart`}
      >
        {qty}
      </span>
      <button
        type="button"
        className={buttonClass}
        onClick={onIncrement}
        aria-label={`Increase quantity of ${itemName}`}
      >
        <Plus size={small ? 13 : 15} strokeWidth={2.6} aria-hidden="true" />
      </button>
    </span>
  );
}
