import { BadgeCheck, HeartHandshake, ReceiptText, ShieldCheck } from "lucide-react";
import { Reveal, SmartImage } from "../ui/Reveal";
import { SectionHeading } from "../ui/SectionHeading";

const REASONS = [
  {
    icon: HeartHandshake,
    title: "Preferences that travel with you",
    body: "Diet, allergens and budget sit in your profile and are checked before Genie suggests a single dish. Change them once — every reply follows.",
  },
  {
    icon: ShieldCheck,
    title: "Guardrails before guesses",
    body: "Jain means dishes flagged Jain-friendly on the menu. A peanut allergy keeps peanut dishes off your list. Totals above ₹2,000 ask for extra approval before anything moves.",
  },
  {
    icon: ReceiptText,
    title: "Menus read properly",
    body: "Five-flame spice levels, allergen lists, prep times and clear rupee prices on every dish card — not just a glossy photo and a star rating.",
  },
  {
    icon: BadgeCheck,
    title: "Nothing ordered without you",
    body: "Genie previews the exact items, fees and an ETA that separates prep time from travel time. Orders require a fresh, one-time confirmation tied to that exact cart — never a vague yes.",
  },
];

export function WhyGenie() {
  return (
    <section className="container-editorial py-20 lg:py-28" aria-labelledby="why-genie-heading">
      <div className="grid items-center gap-14 lg:grid-cols-12 lg:gap-12">
        {/* Editorial image */}
        <div className="order-2 lg:order-1 lg:col-span-5">
          <Reveal y={24}>
            <div className="relative mx-auto max-w-md lg:mx-0">
              <div className="relative aspect-[4/5] overflow-hidden rounded-[2.5rem] rounded-bl-[8rem] bg-sand shadow-float">
                <SmartImage
                  src="/images/story-hands.webp"
                  alt="Friends sharing plates of food across a warmly lit table"
                  className="h-full w-full object-cover"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-ink/40 via-transparent to-transparent"
                />
              </div>

              <figure className="absolute -bottom-6 -right-2 w-[15rem] rounded-[1.5rem] border border-white/70 bg-cream/95 p-5 shadow-float backdrop-blur-xl sm:-right-6 sm:w-[17rem]">
                <span className="font-display text-4xl leading-none text-coral" aria-hidden="true">
                  &ldquo;
                </span>
                <blockquote className="mt-1 font-display text-[1.15rem] italic leading-snug tracking-[-0.01em] text-ink">
                  Finally, a menu that asks what I actually feel like eating.
                </blockquote>
                <figcaption className="mt-3 text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-ink-mute">
                  A very hungry regular
                </figcaption>
              </figure>
            </div>
          </Reveal>
        </div>

        {/* Reasons */}
        <div className="order-1 lg:order-2 lg:col-span-7">
          <SectionHeading
            eyebrow="Why Genie"
            title={
              <span id="why-genie-heading">
                Less scrolling. More <em>understanding.</em>
              </span>
            }
            description="Twiggy Genie is designed as a food assistant that remembers the details that matter — and never talks you into the wrong plate."
          />

          <div className="mt-10 grid gap-5 sm:grid-cols-2">
            {REASONS.map((reason, index) => {
              const Icon = reason.icon;
              return (
                <Reveal key={reason.title} delay={index * 0.06} y={20}>
                  <article className="h-full rounded-[1.6rem] border border-ink/[0.07] bg-cream/75 p-5 transition-all duration-500 hover:-translate-y-1 hover:border-ink/15 hover:bg-cream hover:shadow-card sm:p-6">
                    <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-coral-soft text-coral-deep">
                      <Icon size={20} strokeWidth={1.9} aria-hidden="true" />
                    </span>
                    <h3 className="mt-4 font-display text-[1.3rem] font-medium leading-tight tracking-[-0.018em] text-ink">
                      {reason.title}
                    </h3>
                    <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink-soft">{reason.body}</p>
                  </article>
                </Reveal>
              );
            })}
          </div>

          <p className="mt-5 text-[0.6875rem] leading-relaxed text-ink-mute">
            These guardrails are enforced server-side by the Commerce API for every cart change,
            order preview and order placement — and the Genie agent follows the same rules.
          </p>
        </div>
      </div>
    </section>
  );
}
