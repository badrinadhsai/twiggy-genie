import { cn } from "../../utils/cn";

export function SectionHeading({
  eyebrow,
  title,
  description,
  align = "left",
  tone = "light",
  action,
  className,
  descriptionClassName,
}) {
  const dark = tone === "dark";
  const center = align === "center";
  return (
    <div
      className={cn(
        "flex flex-col gap-6",
        !center && action && "md:flex-row md:items-end md:justify-between",
        className,
      )}
    >
      <div className={cn("max-w-2xl", center && "mx-auto text-center")}>
        {eyebrow && (
          <p
            className={cn(
              "eyebrow flex items-center gap-2.5",
              center && "justify-center",
              dark ? "text-coral-light" : "text-coral",
            )}
          >
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
            {eyebrow}
          </p>
        )}
        <h2
          className={cn(
            "display mt-4 text-balance text-[clamp(2.2rem,4.6vw,3.7rem)]",
            dark ? "text-cream" : "text-ink",
          )}
        >
          {title}
        </h2>
        {description && (
          <p
            className={cn(
              "mt-5 text-pretty text-[0.975rem] leading-relaxed sm:text-base",
              dark ? "text-cream/65" : "text-ink-soft",
              descriptionClassName,
            )}
          >
            {description}
          </p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
