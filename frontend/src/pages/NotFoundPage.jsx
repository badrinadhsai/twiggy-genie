import { useEffect } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Compass, Sparkles } from "lucide-react";
import { Button } from "../components/ui/Button";

export default function NotFoundPage() {
  useEffect(() => {
    document.title = "Page not found — Twiggy Genie";
  }, []);

  return (
    <section className="paper-warm relative overflow-hidden">
      <div className="container-editorial flex min-h-[calc(100dvh-4.5rem)] flex-col items-center justify-center py-20 text-center">
        <p
          aria-hidden="true"
          className="select-none font-display text-[clamp(6rem,20vw,12rem)] font-medium italic leading-none tracking-[-0.04em] text-coral/20"
        >
          404
        </p>
        <p className="eyebrow -mt-4 flex items-center gap-2.5 text-coral sm:-mt-6">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
          Off the menu
        </p>
        <h1 className="display mt-5 max-w-3xl text-balance text-[clamp(2.6rem,5.8vw,4.6rem)] text-ink">
          This table <em className="text-coral">doesn&apos;t exist.</em>
        </h1>
        <p className="mt-5 max-w-lg text-pretty text-base leading-relaxed text-ink-soft">
          The page you were looking for isn&apos;t on the menu — maybe it moved, or the link had
          other plans. Let&apos;s get you back to something delicious.
        </p>

        <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row">
          <Button to="/" size="lg">
            Back to home
            <ArrowRight size={17} aria-hidden="true" />
          </Button>
          <Button to="/genie" variant="ink" size="lg">
            <Sparkles size={16} aria-hidden="true" />
            Talk to Genie
          </Button>
        </div>

        <div className="mt-12 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm">
          {[
            { label: "Restaurants", to: "/restaurants" },
            { label: "Discover dishes", to: "/#discover" },
            { label: "How it works", to: "/#how-it-works" },
            { label: "Order tracking", to: "/track" },
          ].map((link) => (
            <Link
              key={link.label}
              to={link.to}
              className="link-underline inline-flex items-center gap-1.5 font-semibold text-ink-soft transition-colors hover:text-ink"
            >
              <Compass size={14} className="text-coral" aria-hidden="true" />
              {link.label}
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
