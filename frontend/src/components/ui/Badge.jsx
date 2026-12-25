import { cn } from "../../utils/cn";

const tones = {
  cream: "bg-cream/95 text-ink border border-ink/[0.06]",
  ink: "bg-ink text-cream",
  "ink-soft": "bg-ink/[0.06] text-ink-soft",
  coral: "bg-coral text-cream",
  "coral-soft": "bg-coral-soft text-coral-deep",
  sage: "bg-sage text-moss-deep",
  moss: "bg-moss text-cream",
  outline: "border border-ink/15 text-ink-soft",
  "outline-light": "border border-cream/25 text-cream/90",
  "coral-outline": "border border-coral/30 bg-coral/[0.06] text-coral-deep",
  amber: "bg-[#f6e7c8] text-[#7a5416]",
};

const sizes = {
  sm: "px-2.5 py-1 text-[0.6875rem] tracking-[0.01em]",
  md: "px-3 py-1.5 text-xs",
};

export function Badge({ tone = "cream", size = "sm", dot = false, icon: Icon = null, className, children }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full font-semibold leading-none whitespace-nowrap",
        tones[tone] ?? tones.cream,
        sizes[size] ?? sizes.sm,
        className,
      )}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />}
      {Icon && <Icon size={12} strokeWidth={2.4} aria-hidden="true" />}
      {children}
    </span>
  );
}
