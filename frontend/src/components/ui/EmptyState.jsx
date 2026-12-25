import { cn } from "../../utils/cn";

export function EmptyState({ icon: Icon, title, description, action, className, as: Heading = "h3" }) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-[1.75rem] border border-dashed border-ink/15 bg-cream/60 px-6 py-14 text-center",
        className,
      )}
    >
      {Icon && (
        <span className="mb-5 inline-flex h-14 w-14 items-center justify-center rounded-full bg-coral-soft text-coral-deep">
          <Icon size={24} strokeWidth={1.8} aria-hidden="true" />
        </span>
      )}
      <Heading className="font-display text-2xl font-medium tracking-[-0.02em] text-ink">{title}</Heading>
      {description && (
        <p className="mx-auto mt-2 max-w-sm text-pretty text-sm leading-relaxed text-ink-soft">
          {description}
        </p>
      )}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
