import { useMemo, useState } from "react";
import { ArrowUpRight, Sparkles } from "lucide-react";
import { useCatalog } from "../../context/CatalogContext";
import { cn } from "../../utils/cn";
import { Reveal } from "../ui/Reveal";
import { SectionHeading } from "../ui/SectionHeading";
import { Button } from "../ui/Button";
import { DishCard } from "../DishCard";

const noPeanut = (dish) => !dish.allergens.includes("peanut");

function buildTabs(dishes, restaurantsById, dishCount) {
  const isOpenDish = (dish) => restaurantsById[dish.restaurantId]?.isOpen === true;
  return [
    {
      id: "all",
      label: "All plates",
      caption: `Six real dishes from open kitchens — a taste of the ${dishCount.toLocaleString("en-IN")}-dish catalogue.`,
      pick: () =>
        ["D0008", "D0083", "D1472", "D1727", "D1730", "D0003"]
          .map((id) => dishes.find((dish) => dish.id === id))
          .filter((dish) => dish && isOpenDish(dish)),
    },
    {
      id: "spicy-veg",
      label: "Spicy & vegetarian",
      caption: "Vegetarian dishes with real heat (spice level 4–5), peanut-free, from open kitchens.",
      pick: () =>
        dishes
          .filter((dish) => isOpenDish(dish) && dish.diet === "veg" && dish.spice >= 4 && noPeanut(dish))
          .sort(
            (a, b) =>
              b.spice - a.spice ||
              b.rating - a.rating ||
              a.price - b.price ||
              a.id.localeCompare(b.id),
          )
          .slice(0, 6),
    },
    {
      id: "under-300",
      label: "Under ₹300",
      caption: "Top-rated dishes under ₹300, peanut-free, from open kitchens.",
      pick: () =>
        dishes
          .filter((dish) => isOpenDish(dish) && dish.price <= 300 && noPeanut(dish))
          .sort(
            (a, b) =>
              b.rating - a.rating ||
              (restaurantsById[b.restaurantId]?.rating ?? 0) -
                (restaurantsById[a.restaurantId]?.rating ?? 0) ||
              a.price - b.price ||
              a.id.localeCompare(b.id),
          )
          .slice(0, 6),
    },
    {
      id: "jain",
      label: "Jain-friendly",
      caption: "Dishes flagged Jain-friendly in the data (jain_friendly = true), from open kitchens.",
      pick: () =>
        dishes
          .filter((dish) => isOpenDish(dish) && dish.jainFriendly)
          .sort((a, b) => b.rating - a.rating || a.price - b.price || a.id.localeCompare(b.id))
          .slice(0, 6),
    },
    {
      id: "top-rated",
      label: "Top-rated",
      caption: "The highest-rated dishes in the catalogue (4.9 first), from open kitchens.",
      pick: () =>
        dishes
          .filter((dish) => isOpenDish(dish))
          .sort(
            (a, b) =>
              b.rating - a.rating ||
              b.spice - a.spice ||
              a.price - b.price ||
              a.id.localeCompare(b.id),
          )
          .slice(0, 6),
    },
  ];
}

export function DiscoverDishes() {
  const [activeTab, setActiveTab] = useState("all");
  const { restaurants, restaurantsById, dishes, dishesByRestaurant } = useCatalog();
  const dishCount = [...dishesByRestaurant.values()].reduce((sum, list) => sum + list.length, 0) || dishes.length;
  const tabs = useMemo(
    () => buildTabs(dishes, restaurantsById, dishCount),
    [dishes, restaurantsById, dishCount],
  );
  const tab = tabs.find((item) => item.id === activeTab) ?? tabs[0];
  const visibleDishes = useMemo(() => tab.pick(), [tab]);

  return (
    <section id="discover" className="container-editorial scroll-mt-24 py-20 lg:py-28">
      <SectionHeading
        eyebrow="Discover dishes"
        title={
          <span id="discover-heading">
            A few plates to start the <em>conversation.</em>
          </span>
        }
        description={`Slice the live catalogue of ${restaurants.length} kitchens and ${dishes.length.toLocaleString("en-IN")} dishes by craving. Every dish shows its veg / non-veg / egg mark, five-flame spice meter, Jain-friendly flag, allergens, prep time and real price — no guessing required.`}
      />

      <div className="mt-9 flex flex-col gap-4">
        <div
          role="group"
          aria-label="Filter discovered dishes by craving"
          className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 sm:mx-0 sm:flex-wrap sm:px-0"
        >
          {tabs.map((item) => {
            const active = item.id === activeTab;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => setActiveTab(item.id)}
                className={cn(
                  "shrink-0 rounded-full border px-4 py-2 text-[0.8125rem] font-semibold transition-all duration-300",
                  active
                    ? "border-ink bg-ink text-cream shadow-[0_12px_24px_-16px_rgba(28,26,23,0.7)]"
                    : "border-ink/12 bg-cream/70 text-ink-soft hover:border-ink/30 hover:text-ink",
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>
        <p className="text-[0.8125rem] text-ink-mute" aria-live="polite">
          {tab.caption}
        </p>
      </div>

      <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {visibleDishes.map((dish, index) => (
          <Reveal key={`${tab.id}-${dish.id}`} delay={index * 0.05} y={20} className="h-full">
            <DishCard dish={dish} showRestaurant className="h-full" />
          </Reveal>
        ))}
      </div>

      <div className="mt-10 flex flex-col items-start justify-between gap-4 rounded-[1.75rem] border border-ink/[0.07] bg-cream/70 px-6 py-5 sm:flex-row sm:items-center">
        <p className="max-w-xl text-[0.8125rem] leading-relaxed text-ink-soft">
          <span className="font-semibold text-ink">Can&apos;t decide?</span> Tell Genie your craving,
          budget and spice tolerance — Genie will shortlist a few real dishes and remember your
          diet and allergens.
        </p>
        <div className="flex flex-wrap gap-2.5">
          <Button to="/genie" size="sm">
            <Sparkles size={14} aria-hidden="true" />
            Talk to Genie
          </Button>
          <Button to="/restaurants" size="sm" variant="outline">
            Full menus
            <ArrowUpRight size={14} aria-hidden="true" />
          </Button>
        </div>
      </div>
    </section>
  );
}
