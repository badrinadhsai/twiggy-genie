import { ArrowRight, Info, Sparkles } from "lucide-react";
import { SmartImage } from "../ui/Reveal";
import { Button } from "../ui/Button";

export function FinalCta() {
  return (
    <section className="relative isolate overflow-hidden bg-ink text-cream">
      <SmartImage
        src="/images/cta-table.webp"
        alt=""
        className="absolute inset-0 -z-20 h-full w-full object-cover"
      />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-ink/75" />
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-[radial-gradient(60rem_32rem_at_50%_120%,rgba(217,85,43,0.45),transparent_65%)]"
      />

      <div className="container-editorial py-24 text-center lg:py-32">
        <p className="eyebrow inline-flex items-center gap-2.5 text-coral-light">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
          Your next meal is one sentence away
        </p>
        <h2 className="display mx-auto mt-6 max-w-4xl text-balance text-[clamp(2.7rem,6vw,5rem)] text-cream">
          Hungry? Start a <em className="text-coral-light">conversation.</em>
        </h2>
        <p className="mx-auto mt-6 max-w-xl text-pretty text-base leading-relaxed text-cream/70 sm:text-lg">
          Tell Genie what you&apos;re craving — spicy, mild, Jain, under ₹300, or simply
          &ldquo;something delicious&rdquo;.
        </p>

        <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Button to="/genie" size="lg" className="w-full sm:w-auto">
            <Sparkles size={17} strokeWidth={2.2} aria-hidden="true" />
            Talk to Genie
            <ArrowRight size={17} aria-hidden="true" />
          </Button>
          <Button to="/restaurants" variant="outline-light" size="lg" className="w-full sm:w-auto">
            Browse restaurants
          </Button>
        </div>

        <p className="mx-auto mt-6 flex max-w-lg items-start justify-center gap-2 text-xs leading-relaxed text-cream/50">
          <Info size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
          Genie uses a live AI model over our restaurant catalogue. Orders are simulated and no real
          payments are taken.
        </p>
      </div>
    </section>
  );
}
