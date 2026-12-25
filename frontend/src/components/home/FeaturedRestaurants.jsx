import { ArrowUpRight } from "lucide-react";
import { useCatalog } from "../../context/CatalogContext";
import { Reveal } from "../ui/Reveal";
import { SectionHeading } from "../ui/SectionHeading";
import { Button } from "../ui/Button";
import { RestaurantCard } from "../RestaurantCard";

// Real dataset restaurant IDs (all open, high-rated kitchens with varied cuisines).
const FEATURED_HERO = "R059";
const FEATURED_SIDE = ["R070", "R001"];

export function FeaturedRestaurants() {
  const { restaurants, restaurantsById } = useCatalog();
  const hero = restaurantsById[FEATURED_HERO];
  const side = FEATURED_SIDE.map((id) => restaurantsById[id]).filter(Boolean);

  return (
    <section className="border-y border-ink/[0.06] bg-cream" aria-labelledby="featured-heading">
      <div className="container-editorial py-20 lg:py-28">
        <SectionHeading
          eyebrow="Featured kitchens"
          title={
            <span id="featured-heading">
              Tables worth <em>talking</em> about.
            </span>
          }
          description="Three high-rated kitchens open right now, served live from the Twiggy Genie API — real menus, honest five-flame spice levels, allergens and rupee prices."
          action={
            <Button to="/restaurants" variant="outline">
              See all {restaurants.length} kitchens
              <ArrowUpRight size={16} aria-hidden="true" />
            </Button>
          }
        />

        <div className="mt-12 grid gap-6 lg:grid-cols-12">
          {hero && (
            <Reveal className="lg:col-span-7" y={22}>
              <RestaurantCard restaurant={hero} variant="hero" className="h-full" />
            </Reveal>
          )}
          <div className="flex flex-col gap-6 lg:col-span-5">
            {side.map((restaurant, index) => (
              <Reveal key={restaurant.id} delay={0.08 + index * 0.08} y={22} className="flex-1">
                <RestaurantCard restaurant={restaurant} variant="wide" className="h-full min-h-[11rem]" />
              </Reveal>
            ))}
            <Reveal delay={0.24} y={22}>
              <div className="flex items-center justify-between gap-4 rounded-[1.75rem] border border-dashed border-ink/15 px-5 py-4">
                <p className="text-[0.8125rem] leading-relaxed text-ink-soft">
                  <span className="font-semibold text-ink">Looking for something specific?</span>{" "}
                  Biryani, dosa, noodles or a dessert — ask Genie.
                </p>
                <Button to="/genie" size="sm" className="shrink-0">
                  Ask Genie
                </Button>
              </div>
            </Reveal>
          </div>
        </div>
      </div>
    </section>
  );
}
