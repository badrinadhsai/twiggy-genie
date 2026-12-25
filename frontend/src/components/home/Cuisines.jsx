import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { useCatalog } from "../../context/CatalogContext";
import { CUISINES } from "../../utils/constants";
import { Reveal, SmartImage } from "../ui/Reveal";
import { SectionHeading } from "../ui/SectionHeading";
import { Button } from "../ui/Button";

function kitchenCount(restaurants, cuisine) {
  return restaurants.filter(
    (restaurant) => restaurant.cuisine === cuisine.label || (restaurant.cuisines ?? []).includes(cuisine.label),
  ).length;
}

export function Cuisines() {
  const { restaurants, cities, cuisines } = useCatalog();

  return (
    <section className="container-editorial py-20 lg:py-28" aria-labelledby="cuisines-heading">
      <SectionHeading
        eyebrow="Cuisines"
        title={
          <span id="cuisines-heading">
            Pick a <em>mood</em>, not a menu.
          </span>
        }
        description={`${cuisines.length || 8} cuisines from the API catalogue, cooked across ${cities.length || 6} cities. Start with a cuisine and let Genie narrow it down from there.`}
        action={
          <Button to="/restaurants" variant="outline">
            All restaurants
            <ArrowUpRight size={16} aria-hidden="true" />
          </Button>
        }
      />

      <ul className="mt-12 grid grid-cols-4 gap-x-4 gap-y-8 sm:gap-x-6 lg:grid-cols-8">
        {CUISINES.map((cuisine, index) => {
          const count = kitchenCount(restaurants, cuisine);
          return (
            <li key={cuisine.slug}>
              <Reveal delay={index * 0.04} y={18}>
                <Link
                  to={`/restaurants?cuisine=${encodeURIComponent(cuisine.label)}`}
                  className="group flex flex-col items-center text-center"
                >
                  <span className="relative block h-20 w-20 overflow-hidden rounded-full bg-sand p-1 ring-1 ring-ink/[0.08] transition-all duration-500 group-hover:-translate-y-1 group-hover:ring-2 group-hover:ring-coral sm:h-28 sm:w-28">
                    <SmartImage
                      src={cuisine.image}
                      alt=""
                      className="h-full w-full rounded-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-110"
                    />
                    <span
                      aria-hidden="true"
                      className="absolute inset-1 rounded-full bg-ink/0 transition-colors duration-500 group-hover:bg-ink/10"
                    />
                  </span>
                  <span className="mt-3 font-display text-[0.95rem] font-medium leading-tight tracking-[-0.01em] text-ink transition-colors group-hover:text-coral-deep sm:text-[1.05rem]">
                    {cuisine.label}
                  </span>
                  <span className="mt-1 text-[0.6875rem] font-medium text-ink-mute">
                    {count} {count === 1 ? "kitchen" : "kitchens"}
                  </span>
                </Link>
              </Reveal>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
