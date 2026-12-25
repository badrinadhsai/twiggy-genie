import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, ArrowUpRight, Info, Sparkles } from "lucide-react";
import { useCatalog } from "../../context/CatalogContext";
import { PROMPT_CHIPS } from "../../data/geniePrompts";
import { SPICE_LEVELS } from "../../utils/constants";
import { formatINR } from "../../utils/format";
import { SmartImage } from "../ui/Reveal";

export function Hero() {
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();
  const [query, setQuery] = useState("");
  const {
    restaurants,
    restaurantsById,
    cities,
    dishes,
    dishesById,
  } = useCatalog();

  const stats = [
    {
      value: String(restaurants.length),
      label: `restaurants across ${cities.length} cities`,
    },
    {
      value: dishes.length.toLocaleString("en-IN"),
      label: "dishes to explore across live menus",
    },
    { value: "08", label: "cuisines to wander through" },
    { value: "00", label: "payments charged — simulated orders" },
  ];

  // Real API dish used as the illustrative assistant preview.
  const previewDish = dishesById["D1472"] ?? dishes[0];
  const previewRestaurant = previewDish ? restaurantsById[previewDish.restaurantId] : null;

  const askGenie = (event) => {
    event.preventDefault();
    const text = query.trim();
    navigate(text ? `/genie?q=${encodeURIComponent(text)}` : "/genie");
  };

  const fadeUp = reduceMotion
    ? {}
    : {
        initial: { opacity: 0, y: 24 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.8, ease: [0.22, 1, 0.36, 1] },
      };

  return (
    <section className="paper-warm relative overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-40 top-10 h-[30rem] w-[30rem] rounded-full bg-coral/[0.07] blur-3xl"
      />
      <div className="container-editorial pb-16 pt-10 sm:pt-14 lg:pb-24 lg:pt-20">
        <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-10">
          {/* Copy + conversational search */}
          <motion.div className="lg:col-span-6" {...fadeUp}>
            <p className="inline-flex items-center gap-2.5 rounded-full border border-ink/10 bg-cream/80 py-1.5 pl-2 pr-4 text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-ink-soft shadow-[0_10px_30px_-24px_rgba(28,26,23,0.5)]">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-coral text-cream">
                <Sparkles size={13} strokeWidth={2.2} aria-hidden="true" />
              </span>
              Your craving-to-doorstep food assistant
            </p>

            <h1 className="display mt-6 text-balance text-[clamp(3.1rem,7.2vw,5.75rem)] text-ink">
              Good food begins with a{" "}
              <span className="relative inline-block whitespace-nowrap">
                <em className="text-coral">conversation.</em>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 300 14"
                  preserveAspectRatio="none"
                  className="absolute -bottom-2 left-0 h-3 w-full text-coral/45"
                >
                  <path
                    d="M4 9.5C62 3 142 2.4 296 7.6"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
            </h1>

            <p className="mt-7 max-w-xl text-pretty text-[1.05rem] leading-relaxed text-ink-soft sm:text-lg">
              Tell Genie what you&apos;re craving. Your preferences, budget and dietary needs are
              always part of the conversation.
            </p>

            <form
              onSubmit={askGenie}
              role="search"
              aria-label="Ask Genie for food"
              className="mt-8 flex max-w-xl items-center gap-2 rounded-full border border-ink/10 bg-cream p-2 pl-4 shadow-float transition-all duration-300 focus-within:border-coral/45 focus-within:ring-4 focus-within:ring-coral/10 sm:pl-5"
            >
              <Sparkles size={19} className="hidden shrink-0 text-coral sm:block" aria-hidden="true" />
              <label htmlFor="hero-craving" className="sr-only">
                What are you craving?
              </label>
              <input
                id="hero-craving"
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="What are you craving today?"
                autoComplete="off"
                className="h-11 min-w-0 flex-1 bg-transparent text-[0.95rem] text-ink placeholder:text-ink-mute/80 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-coral px-5 text-sm font-semibold text-cream shadow-[0_12px_26px_-14px_rgba(217,85,43,0.85)] transition-all duration-300 hover:-translate-y-0.5 hover:bg-coral-deep active:scale-95 sm:px-6"
              >
                Ask Genie
                <ArrowRight size={16} strokeWidth={2.3} aria-hidden="true" />
              </button>
            </form>

            <div className="mt-5">
              <p className="text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-ink-mute">
                Or start with a craving
              </p>
              <ul className="mt-3 flex flex-wrap gap-2">
                {PROMPT_CHIPS.map((chip) => (
                  <li key={chip.label}>
                    <Link
                      to={`/genie?q=${encodeURIComponent(chip.prompt)}`}
                      title={chip.prompt}
                      className="group inline-flex items-center gap-1.5 rounded-full border border-ink/12 bg-cream/70 px-3.5 py-2 text-[0.8125rem] font-semibold text-ink-soft transition-all duration-300 hover:-translate-y-0.5 hover:border-coral/40 hover:bg-cream hover:text-ink hover:shadow-[0_12px_24px_-18px_rgba(28,26,23,0.5)]"
                    >
                      <Sparkles
                        size={13}
                        className="text-coral transition-transform duration-300 group-hover:rotate-12"
                        aria-hidden="true"
                      />
                      {chip.label}
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="mt-3.5 flex items-center gap-1.5 text-[0.6875rem] leading-relaxed text-ink-mute">
                <Info size={12} className="shrink-0" aria-hidden="true" />
                Prompt chips open Genie with a live AI model over real menus and accounts. Orders
                are simulated and no payment is taken.
              </p>
            </div>
          </motion.div>

          {/* Cinematic imagery + floating assistant preview */}
          <motion.div
            className="relative lg:col-span-6"
            initial={reduceMotion ? false : { opacity: 0, y: 30, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.9, delay: reduceMotion ? 0 : 0.12, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="relative mx-auto w-full max-w-[34rem] lg:mr-0">
              <div className="relative aspect-[4/5] max-h-[38rem] overflow-hidden rounded-[2.5rem] rounded-tr-[8rem] bg-sand shadow-float sm:aspect-[5/5.4]">
                <SmartImage
                  src="/images/hero-spread.webp"
                  alt="A warm table spread of colourful Indian dishes, breads and chutneys"
                  priority
                  className="h-full w-full object-cover"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-ink/45 via-transparent to-ink/5"
                />
                <p className="absolute bottom-6 right-6 hidden rounded-full bg-ink/45 px-3.5 py-1.5 text-[0.625rem] font-semibold uppercase tracking-[0.16em] text-cream backdrop-blur-md sm:block">
                  Illustrative spread · decorative image
                </p>
              </div>

              {/* Coral seal */}
              <div className="absolute -right-2 top-6 z-10 flex h-24 w-24 rotate-6 flex-col items-center justify-center gap-0.5 rounded-full bg-coral text-cream shadow-float sm:-right-5 sm:top-8 sm:h-28 sm:w-28">
                <Sparkles size={17} aria-hidden="true" />
                <span className="font-display text-[1.35rem] italic leading-none">Just ask.</span>
                <span className="text-[0.5rem] font-bold uppercase tracking-[0.2em] text-cream/80">
                  Genie listens
                </span>
              </div>

              {/* Floating assistant preview */}
              <div className="absolute -bottom-8 left-0 z-10 w-[min(19.5rem,86vw)] sm:-left-8 sm:-bottom-10">
                <div className="animate-float-slow rounded-[1.6rem] border border-white/70 bg-cream/95 p-4 shadow-float backdrop-blur-xl">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-coral text-cream">
                        <Sparkles size={14} aria-hidden="true" />
                      </span>
                      <div>
                        <p className="font-display text-[1.05rem] font-semibold leading-none tracking-[-0.02em] text-ink">
                          Genie
                        </p>
                        <p className="mt-0.5 text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-ink-mute">
                          Assistant preview
                        </p>
                      </div>
                    </div>
                    <span className="rounded-full bg-coral-soft px-2.5 py-1 text-[0.5625rem] font-bold uppercase tracking-[0.12em] text-coral-deep">
                      Try it live
                    </span>
                  </div>

                  <div className="mt-3.5 space-y-2.5">
                    <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-ink px-3.5 py-2 text-xs font-medium leading-relaxed text-cream">
                      Something spicy, vegetarian, under ₹300.
                    </p>
                    <p className="w-fit max-w-[92%] rounded-2xl rounded-tl-md border border-ink/[0.07] bg-ivory px-3.5 py-2 text-xs leading-relaxed text-ink-soft">
                      I&apos;ll look for vegetarian options with a little extra spice, within your budget.
                    </p>
                    {previewDish && (
                      <div className="flex items-center gap-2.5 rounded-2xl border border-ink/[0.07] bg-white/70 p-2">
                        <img
                          src={previewDish.image}
                          alt=""
                          loading="lazy"
                          className="h-11 w-11 rounded-xl object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-ink">{previewDish.name}</p>
                          <p className="truncate text-[0.6875rem] text-ink-mute">
                            {previewRestaurant?.name ?? "Kitchen"} ·{" "}
                            {(SPICE_LEVELS[previewDish.spice] ?? "Mild").toLowerCase()}
                          </p>
                        </div>
                        <span className="pr-1 text-xs font-bold text-ink">{formatINR(previewDish.price)}</span>
                      </div>
                    )}
                  </div>

                  <Link
                    to={`/genie?q=${encodeURIComponent(PROMPT_CHIPS[0].prompt)}`}
                    className="mt-3 inline-flex items-center gap-1.5 text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-coral-deep transition-colors hover:text-ink"
                  >
                    Continue in Genie
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>
          </motion.div>
        </div>

        {/* Honest stats */}
        <div className="mt-24 grid grid-cols-2 gap-px overflow-hidden rounded-[1.75rem] border border-ink/[0.07] bg-ink/[0.07] sm:grid-cols-4 lg:mt-28">
          {stats.map((stat) => (
            <div key={stat.label} className="bg-cream/75 px-5 py-5 backdrop-blur-sm sm:px-6 sm:py-6">
              <p className="font-display text-[2.1rem] font-medium leading-none tracking-[-0.02em] text-ink">
                {stat.value}
              </p>
              <p className="mt-2 text-xs leading-snug text-ink-mute">{stat.label}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
