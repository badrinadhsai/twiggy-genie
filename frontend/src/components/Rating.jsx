import { Star } from "lucide-react";
import { cn } from "../utils/cn";
import { formatCount, formatRating } from "../utils/format";

export function Rating({ value, count, tone = "light", size = "md", className }) {
  const dark = tone === "dark";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 font-semibold",
        size === "sm" ? "text-xs" : "text-sm",
        dark ? "text-cream" : "text-ink",
        className,
      )}
    >
      <Star
        size={size === "sm" ? 13 : 15}
        strokeWidth={1.8}
        className={cn("fill-current", dark ? "text-gold" : "text-gold")}
        aria-hidden="true"
      />
      <span>{formatRating(value)}</span>
      {count !== undefined && count !== null && (
        <span className={cn("font-medium", dark ? "text-cream/55" : "text-ink-mute")}>
          ({formatCount(count)})
        </span>
      )}
      <span className="sr-only">out of 5</span>
    </span>
  );
}
