import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUpRight, Menu, ShoppingBag, Sparkles, UserRound, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { useLockBodyScroll } from "../hooks/useLockBodyScroll";
import { cn } from "../utils/cn";
import { formatINR } from "../utils/format";
import { Logo } from "./Logo";
import { Button } from "./ui/Button";

const NAV_LINKS = [
  { label: "Discover", to: "/#discover", hash: "#discover" },
  { label: "Restaurants", to: "/restaurants", path: "/restaurants" },
  { label: "How it works", to: "/#how-it-works", hash: "#how-it-works" },
];

function initialsOf(name = "") {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function Navbar() {
  const location = useLocation();
  const { itemCount, openCart, totals } = useCart();
  const { isSignedIn, profile } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useLockBodyScroll(menuOpen);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname, location.hash, location.search]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const isActive = (link) => {
    if (link.path) return location.pathname.startsWith(link.path);
    return location.pathname === "/" && location.hash === link.hash;
  };

  const cartLabel = itemCount > 0 ? `Open cart, ${itemCount} ${itemCount === 1 ? "item" : "items"}` : "Open cart, empty";

  const cartButton = (
    <button
      type="button"
      onClick={openCart}
      aria-label={cartLabel}
      className="relative inline-flex h-11 w-11 items-center justify-center rounded-full border border-ink/10 bg-cream/80 text-ink transition-all duration-300 hover:-translate-y-0.5 hover:border-ink/25 hover:bg-cream"
    >
      <ShoppingBag size={18} strokeWidth={1.9} aria-hidden="true" />
      {itemCount > 0 && (
        <span
          aria-hidden="true"
          className="absolute -right-1 -top-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-coral px-1 text-[0.65rem] font-bold leading-none text-cream shadow-[0_6px_12px_-6px_rgba(217,85,43,0.9)]"
        >
          {itemCount > 9 ? "9+" : itemCount}
        </span>
      )}
    </button>
  );

  return (
    <header className="fixed inset-x-0 top-0 z-50">
      <div
        className={cn(
          "border-b transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]",
          scrolled || menuOpen
            ? "border-ink/[0.07] bg-cream/90 shadow-[0_16px_40px_-32px_rgba(28,26,23,0.45)] backdrop-blur-xl"
            : "border-transparent bg-ivory/80 backdrop-blur-md",
        )}
      >
        <nav aria-label="Primary" className="container-editorial flex h-[4.5rem] items-center justify-between gap-4">
          <Logo onClick={() => setMenuOpen(false)} />

          <ul className="hidden items-center gap-8 lg:flex">
            {NAV_LINKS.map((link) => (
              <li key={link.label}>
                <Link
                  to={link.to}
                  className={cn(
                    "link-underline relative inline-flex items-center gap-1.5 py-1 text-sm font-semibold tracking-[-0.01em] transition-colors",
                    isActive(link) ? "text-ink" : "text-ink-soft hover:text-ink",
                  )}
                  aria-current={isActive(link) ? "page" : undefined}
                >
                  {isActive(link) && (
                    <span className="h-1.5 w-1.5 rounded-full bg-coral" aria-hidden="true" />
                  )}
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>

          <div className="flex items-center gap-2 sm:gap-2.5">
            {cartButton}

            {isSignedIn ? (
              <Link
                to="/profile"
                aria-label={`Open profile for ${profile.name}`}
                title={`${profile.name} · signed in`}
                className="hidden items-center gap-2 rounded-full border border-ink/10 bg-cream/80 py-1 pl-1 pr-3.5 text-sm font-semibold text-ink transition-colors hover:border-ink/25 sm:inline-flex"
              >
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-moss text-xs font-bold text-cream">
                  {initialsOf(profile.name) || <UserRound size={14} aria-hidden="true" />}
                </span>
                <span className="hidden xl:inline">Profile</span>
              </Link>
            ) : (
              <Link
                to="/login"
                className="link-underline hidden px-2 py-1 text-sm font-semibold text-ink-soft transition-colors hover:text-ink sm:inline-flex"
              >
                Sign in
              </Link>
            )}

            <Button to="/genie" size="sm" className="hidden h-10 px-5 sm:inline-flex">
              <Sparkles size={15} strokeWidth={2.2} aria-hidden="true" />
              Talk to Genie
            </Button>

            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              aria-controls="mobile-menu"
              className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-ink/10 bg-cream/80 text-ink transition-colors hover:border-ink/25 lg:hidden"
            >
              {menuOpen ? <X size={19} aria-hidden="true" /> : <Menu size={19} aria-hidden="true" />}
            </button>
          </div>
        </nav>
      </div>

      <AnimatePresence>
        {menuOpen && (
          <motion.div
            id="mobile-menu"
            key="mobile-menu"
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-x-0 bottom-0 top-[4.5rem] z-40 overflow-y-auto bg-cream px-6 pb-10 pt-6 lg:hidden"
          >
            <p className="eyebrow text-coral">Explore Twiggy Genie</p>
            <ul className="mt-5 divide-y divide-ink/[0.07] border-y border-ink/[0.07]">
              {NAV_LINKS.map((link, index) => (
                <li key={link.label}>
                  <Link
                    to={link.to}
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center justify-between gap-4 py-4"
                  >
                    <span className="flex items-baseline gap-4">
                      <span className="text-[0.6875rem] font-bold tracking-[0.16em] text-ink-mute">
                        0{index + 1}
                      </span>
                      <span className="font-display text-[1.9rem] font-medium leading-none tracking-[-0.02em] text-ink">
                        {link.label}
                      </span>
                    </span>
                    <ArrowUpRight size={20} className="text-coral" aria-hidden="true" />
                  </Link>
                </li>
              ))}
              <li>
                <Link
                  to="/track"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center justify-between gap-4 py-4"
                >
                  <span className="flex items-baseline gap-4">
                    <span className="text-[0.6875rem] font-bold tracking-[0.16em] text-ink-mute">04</span>
                    <span className="font-display text-[1.9rem] font-medium leading-none tracking-[-0.02em] text-ink">
                      Track orders
                    </span>
                  </span>
                  <ArrowUpRight size={20} className="text-coral" aria-hidden="true" />
                </Link>
              </li>
            </ul>

            <div className="mt-6 rounded-2xl border border-ink/[0.08] bg-ivory/70 p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <ShoppingBag size={16} className="text-coral" aria-hidden="true" />
                  {itemCount > 0
                    ? `${itemCount} ${itemCount === 1 ? "item" : "items"} in your cart`
                    : "Your cart is empty"}
                </p>
                {itemCount > 0 && (
                  <span className="text-sm font-bold tabular-nums text-ink">{formatINR(totals.total)}</span>
                )}
              </div>
              <Button
                variant="outline"
                size="sm"
                className="mt-3 w-full"
                onClick={() => {
                  setMenuOpen(false);
                  openCart();
                }}
              >
                Open cart
              </Button>
            </div>

            <div className="mt-6 flex flex-col gap-3">
              <Button
                to="/genie"
                size="lg"
                className="w-full"
                onClick={() => setMenuOpen(false)}
              >
                <Sparkles size={16} strokeWidth={2.2} aria-hidden="true" />
                Talk to Genie
              </Button>
              {isSignedIn ? (
                <Button
                  to="/profile"
                  variant="outline"
                  size="lg"
                  className="w-full"
                  onClick={() => setMenuOpen(false)}
                >
                  <UserRound size={16} aria-hidden="true" />
                  Profile · {profile.name.split(" ")[0]}
                </Button>
              ) : (
                <Button
                  to="/login"
                  variant="outline"
                  size="lg"
                  className="w-full"
                  onClick={() => setMenuOpen(false)}
                >
                  Sign in
                </Button>
              )}
            </div>
            <p className="mt-5 text-center text-[0.6875rem] leading-relaxed text-ink-mute">
              Live menus, secure accounts, simulated orders and a live Genie assistant.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
