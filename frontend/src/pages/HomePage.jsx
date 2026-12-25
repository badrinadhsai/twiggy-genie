import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import { useCatalog } from "../context/CatalogContext";
import { Hero } from "../components/home/Hero";
import { Ticker } from "../components/home/Ticker";
import { Cuisines } from "../components/home/Cuisines";
import { FeaturedRestaurants } from "../components/home/FeaturedRestaurants";
import { DiscoverDishes } from "../components/home/DiscoverDishes";
import { HowItWorks } from "../components/home/HowItWorks";
import { WhyGenie } from "../components/home/WhyGenie";
import { FinalCta } from "../components/home/FinalCta";
import { Button } from "../components/ui/Button";

export default function HomePage() {
  const location = useLocation();
  const { status, error, reload, restaurants, dishes } = useCatalog();

  useEffect(() => {
    document.title = "Twiggy Genie — Good food begins with a conversation.";
  }, []);

  // Makes in-page hash links work even when the browser tries to restore scroll
  // before React has painted the home sections.
  useEffect(() => {
    if (!location.hash) return undefined;
    const id = decodeURIComponent(location.hash.slice(1));
    const timer = setTimeout(() => {
      document.getElementById(id)?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    }, 120);
    return () => clearTimeout(timer);
  }, [location.hash, status]);

  if (status === "loading" && restaurants.length === 0) {
    return (
      <section className="container-editorial flex min-h-[60vh] flex-col items-center justify-center gap-4 py-24 text-center">
        <Loader2 size={28} className="animate-spin text-coral" aria-hidden="true" />
        <p className="text-sm font-semibold text-ink" role="status">
          Loading restaurants and dishes from the Twiggy Genie API…
        </p>
      </section>
    );
  }

  if (status === "error" && restaurants.length === 0) {
    return (
      <section className="container-editorial flex min-h-[60vh] flex-col items-center justify-center gap-4 py-24 text-center">
        <AlertTriangle size={30} className="text-coral" aria-hidden="true" />
        <h1 className="font-display text-3xl font-medium text-ink">We couldn&apos;t load the catalogue</h1>
        <p className="max-w-lg text-sm leading-relaxed text-ink-soft" role="alert">
          {error?.message ?? "The backend API did not respond."} Check that the Express backend and
          PostgreSQL are running, then try again.
        </p>
        <Button variant="ink" onClick={reload}>
          <RefreshCw size={15} aria-hidden="true" />
          Try again
        </Button>
      </section>
    );
  }

  if (restaurants.length === 0 || dishes.length === 0) {
    return (
      <section className="container-editorial flex min-h-[60vh] flex-col items-center justify-center gap-3 py-24 text-center">
        <h1 className="font-display text-3xl font-medium text-ink">The catalogue is empty</h1>
        <p className="max-w-lg text-sm text-ink-soft">
          No restaurants or dishes are available yet. Please try reloading in a moment.
        </p>
        <Button variant="ink" onClick={reload}>
          <RefreshCw size={15} aria-hidden="true" />
          Reload catalogue
        </Button>
      </section>
    );
  }

  return (
    <>
      <Hero />
      <Ticker />
      <Cuisines />
      <FeaturedRestaurants />
      <DiscoverDishes />
      <HowItWorks />
      <WhyGenie />
      <FinalCta />
    </>
  );
}
