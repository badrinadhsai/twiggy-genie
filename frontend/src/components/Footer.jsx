import { Link } from "react-router-dom";
import { ArrowUpRight, Info } from "lucide-react";
import { useCart } from "../context/CartContext";
import { BRAND } from "../utils/constants";
import { Logo } from "./Logo";

const EXPLORE_LINKS = [
  { label: "Home", to: "/" },
  { label: "Restaurants", to: "/restaurants" },
  { label: "Discover dishes", to: "/#discover" },
  { label: "How it works", to: "/#how-it-works" },
  { label: "Talk to Genie", to: "/genie" },
];

const PREVIEW_LINKS = [
  { label: "Order tracking", to: "/track" },
  { label: "Order preview", to: "/checkout" },
  { label: "Sign in", to: "/login" },
  { label: "Your profile", to: "/profile" },
  { label: "Create account", to: "/signup" },
];

const TRUST_HIGHLIGHTS = [
  { label: "Diet & allergen checks on every item" },
  { label: "Backend-verified prices, fees & tax" },
  { label: "Explicit confirmation before any order" },
];

export function Footer() {
  const { openCart, itemCount } = useCart();
  const year = new Date().getFullYear();

  return (
    <footer className="bg-ink text-cream">
      <div className="container-editorial pb-10 pt-16 lg:pt-20">
        <div className="grid gap-12 lg:grid-cols-[1.45fr_0.85fr_1fr_1.1fr]">
          <div className="max-w-sm">
            <Logo tone="dark" />
            <p className="display mt-6 text-[1.9rem] text-cream">
              Your cravings. <em className="text-coral-light">Our intelligence.</em>
            </p>
            <p className="mt-4 text-sm leading-relaxed text-cream/60">
              A conversation-first food ordering assistant. Tell Genie what you feel like eating —
              your preferences, budget and dietary needs stay part of the conversation.
            </p>
            <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-cream/15 px-3.5 py-1.5 text-[0.6875rem] font-semibold tracking-[0.04em] text-cream/70">
              <span className="h-1.5 w-1.5 rounded-full bg-coral-light" aria-hidden="true" />
              Live AI food assistant · {BRAND.city}
            </div>
          </div>

          <div>
            <h3 className="eyebrow text-coral-light">Explore</h3>
            <ul className="mt-5 space-y-3">
              {EXPLORE_LINKS.map((link) => (
                <li key={link.label}>
                  <Link
                    to={link.to}
                    className="link-underline text-sm font-medium text-cream/70 transition-colors hover:text-cream"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="eyebrow text-coral-light">Orders &amp; account</h3>
            <ul className="mt-5 space-y-3">
              {PREVIEW_LINKS.map((link) => (
                <li key={link.label}>
                  <Link
                    to={link.to}
                    className="link-underline text-sm font-medium text-cream/70 transition-colors hover:text-cream"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onClick={openCart}
                  className="link-underline text-left text-sm font-medium text-cream/70 transition-colors hover:text-cream"
                >
                  Cart{itemCount > 0 ? ` (${itemCount})` : ""}
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="eyebrow text-coral-light">Built for safety</h3>
            <ul className="mt-5 space-y-3">
              {TRUST_HIGHLIGHTS.map((item) => (
                <li key={item.label} className="flex items-start gap-2.5">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-coral-light/90" aria-hidden="true" />
                  <span className="text-sm leading-snug text-cream/70">{item.label}</span>
                </li>
              ))}
            </ul>
            <Link
              to="/genie"
              className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-coral-light transition-colors hover:text-cream"
            >
              Talk to Genie
              <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </div>

        <div className="mt-12 flex items-start gap-3 rounded-2xl border border-cream/10 bg-cream/[0.04] px-5 py-4">
          <Info size={16} className="mt-0.5 shrink-0 text-coral-light" aria-hidden="true" />
          <p className="text-xs leading-relaxed text-cream/60">
            <span className="font-semibold text-cream/80">Important note:</span> No real payments
            are taken, order tracking uses a simulated kitchen lifecycle, dish photos are
            illustrative and travel ETA is a straight-line estimate rather than live traffic. Genie
            never places an order until you confirm the preview yourself.
          </p>
        </div>

        <div className="mt-8 flex flex-col gap-3 border-t border-cream/10 pt-6 text-xs text-cream/45 sm:flex-row sm:items-center sm:justify-between">
          <p>© {year} Twiggy Genie · A conversation-first food ordering assistant.</p>
          <p>Preferences checked before every order.</p>
        </div>
      </div>
    </footer>
  );
}
