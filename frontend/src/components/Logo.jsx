import { Link } from "react-router-dom";
import logoMark from "../assets/logo-mark.svg";
import { cn } from "../utils/cn";

export function Logo({ tone = "light", className, markOnly = false, to = "/", onClick }) {
  const dark = tone === "dark";
  return (
    <Link
      to={to}
      onClick={onClick}
      aria-label="Twiggy Genie — home"
      className={cn("group inline-flex items-center gap-2.5 rounded-full", className)}
    >
      <img
        src={logoMark}
        alt=""
        width="36"
        height="36"
        className="h-9 w-9 rounded-[11px] shadow-[0_8px_18px_-8px_rgba(217,85,43,0.85)] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-rotate-6"
      />
      {!markOnly && (
        <span
          className={cn(
            "font-display text-[1.4rem] font-semibold leading-none tracking-[-0.025em]",
            dark ? "text-cream" : "text-ink",
          )}
        >
          Twiggy{" "}
          <span className={cn("italic", dark ? "text-coral-light" : "text-coral")}>Genie</span>
        </span>
      )}
    </Link>
  );
}
