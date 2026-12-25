import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Navbar } from "../components/Navbar";
import { Footer } from "../components/Footer";
import { CartDrawer } from "../components/CartDrawer";
import { Toasts } from "../components/Toasts";

/**
 * Scrolls to top on route change, or to the #hash target when a link points at
 * a section on the home page (e.g. "/#discover").
 */
function ScrollManager() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (hash) {
      const id = decodeURIComponent(hash.slice(1));
      let frame = 0;
      let attempts = 0;
      const tryScroll = () => {
        const target = document.getElementById(id);
        if (target) {
          target.scrollIntoView?.({ behavior: "smooth", block: "start" });
          return;
        }
        if (attempts < 12) {
          attempts += 1;
          frame = window.requestAnimationFrame(tryScroll);
        }
      };
      const timer = setTimeout(tryScroll, 60);
      return () => {
        clearTimeout(timer);
        window.cancelAnimationFrame(frame);
      };
    }
    window.scrollTo?.({ top: 0, left: 0 });
    return undefined;
  }, [pathname, hash]);

  return null;
}

export function SiteLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-ivory">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[120] focus:rounded-full focus:bg-ink focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-cream"
      >
        Skip to content
      </a>
      <ScrollManager />
      <Navbar />
      <main id="main-content" className="flex-1 pt-[4.5rem]">
        <Outlet />
      </main>
      <Footer />
      <CartDrawer />
      <Toasts />
    </div>
  );
}
