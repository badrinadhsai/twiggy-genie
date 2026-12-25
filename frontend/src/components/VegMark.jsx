import { cn } from "../utils/cn";

const DIET_STYLES = {
  veg: { label: "Vegetarian", border: "border-moss text-moss" },
  nonveg: { label: "Non-vegetarian", border: "border-[#a8481f] text-[#a8481f]" },
  egg: { label: "Contains egg", border: "border-[#b07d1a] text-[#b07d1a]" },
};

/**
 * Indian veg / non-veg / egg indicator for the dataset's three `veg_type`
 * values: a green square with a dot for vegetarian, a warm brown square with a
 * triangle for non-vegetarian, and an amber square with an egg oval for egg.
 */
export function VegMark({ diet = "veg", size = 16, className }) {
  const key = DIET_STYLES[diet] ? diet : "nonveg";
  const style = DIET_STYLES[key];
  return (
    <span
      role="img"
      aria-label={style.label}
      title={style.label}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-[3px] border-[1.5px] bg-cream/80",
        style.border,
        className,
      )}
      style={{ width: size, height: size }}
    >
      {key === "veg" && (
        <span
          aria-hidden="true"
          className="block rounded-full bg-current"
          style={{ width: Math.round(size * 0.42), height: Math.round(size * 0.42) }}
        />
      )}
      {key === "nonveg" && (
        <svg
          aria-hidden="true"
          viewBox="0 0 10 10"
          style={{ width: Math.round(size * 0.62), height: Math.round(size * 0.62) }}
        >
          <path d="M5 1.1 9.2 8.7H0.8L5 1.1Z" fill="currentColor" />
        </svg>
      )}
      {key === "egg" && (
        <svg
          aria-hidden="true"
          viewBox="0 0 10 12"
          style={{ width: Math.round(size * 0.5), height: Math.round(size * 0.6) }}
        >
          <ellipse cx="5" cy="6" rx="3.6" ry="4.7" fill="currentColor" />
        </svg>
      )}
    </span>
  );
}
