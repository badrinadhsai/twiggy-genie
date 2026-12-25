import { Flame } from "lucide-react";
import { SPICE_LEVELS } from "../utils/constants";
import { cn } from "../utils/cn";

/** Five-flame spice indicator, matching dataset spice_level 0–5. Level 0 shows no lit flames. */
export function SpiceMeter({ level = 0, showLabel = true, className, tone = "light" }) {
  const safeLevel = Math.max(0, Math.min(5, Number(level) || 0));
  const label = SPICE_LEVELS[safeLevel] ?? SPICE_LEVELS[0];
  return (
    <span
      className={cn("inline-flex items-center gap-1.5", className)}
      role="img"
      aria-label={`Spice level: ${label} (${safeLevel} of 5)`}
      title={`Spice level: ${label}`}
    >
      <span className="inline-flex items-center gap-[1px]" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((step) => (
          <Flame
            key={step}
            size={13}
            strokeWidth={2}
            className={cn(
              "transition-colors",
              step <= safeLevel
                ? tone === "dark"
                  ? "fill-coral-light text-coral-light"
                  : "fill-coral text-coral"
                : tone === "dark"
                  ? "text-cream/25"
                  : "text-ink/20",
            )}
          />
        ))}
      </span>
      {showLabel && (
        <span
          className={cn(
            "text-[0.6875rem] font-semibold uppercase tracking-[0.08em]",
            tone === "dark" ? "text-cream/60" : "text-ink-mute",
          )}
        >
          {label}
        </span>
      )}
    </span>
  );
}
