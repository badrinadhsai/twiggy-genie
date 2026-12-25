import { Link } from "react-router-dom";
import { cn } from "../../utils/cn";

const base =
  "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold tracking-[-0.01em] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral disabled:pointer-events-none disabled:opacity-50 active:scale-[0.97]";

const variants = {
  primary:
    "bg-coral text-cream shadow-[0_12px_26px_-14px_rgba(217,85,43,0.85)] hover:-translate-y-0.5 hover:bg-coral-deep hover:shadow-[0_18px_34px_-16px_rgba(217,85,43,0.85)]",
  ink: "bg-ink text-cream shadow-[0_12px_26px_-16px_rgba(28,26,23,0.8)] hover:-translate-y-0.5 hover:bg-ink-soft",
  outline: "border border-ink/15 bg-transparent text-ink hover:border-ink/40 hover:bg-ink/[0.04]",
  light:
    "bg-cream text-ink shadow-[0_12px_28px_-16px_rgba(28,26,23,0.5)] hover:-translate-y-0.5 hover:bg-white",
  ghost: "text-ink hover:bg-ink/[0.06]",
  "outline-light": "border border-cream/35 text-cream hover:border-cream/70 hover:bg-cream/10",
  "ghost-light": "text-cream hover:bg-cream/10",
};

const sizes = {
  sm: "h-9 px-4 text-[0.8125rem]",
  md: "h-11 px-5 text-sm",
  lg: "h-[3.25rem] px-7 text-[0.95rem]",
  icon: "h-11 w-11 p-0",
  "icon-sm": "h-9 w-9 p-0",
};

export function Button({
  to,
  href,
  variant = "primary",
  size = "md",
  className,
  children,
  type = "button",
  ref,
  ...rest
}) {
  const classes = cn(base, variants[variant] ?? variants.primary, sizes[size] ?? sizes.md, className);
  if (to) {
    return (
      <Link ref={ref} to={to} className={classes} {...rest}>
        {children}
      </Link>
    );
  }
  if (href) {
    return (
      <a ref={ref} href={href} className={classes} {...rest}>
        {children}
      </a>
    );
  }
  return (
    <button ref={ref} type={type} className={classes} {...rest}>
      {children}
    </button>
  );
}
