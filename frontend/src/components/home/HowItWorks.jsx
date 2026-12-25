import { ArrowRight, Info, Sparkles } from "lucide-react";
import { DEMO_SCRIPT_STEPS } from "../../data/geniePrompts";
import { cn } from "../../utils/cn";
import { Button } from "../ui/Button";
import { SectionHeading } from "../ui/SectionHeading";

const STEPS = [
  {
    title: "Tell Genie what you're craving",
    body: "A dish, a mood, a budget, a diet. Type it the way you'd say it to a friend — “spicy veg under ₹300” works beautifully.",
  },
  {
    title: "Genie reads the menus",
    body: "Searching restaurants, pulling menus and checking spice, price, diet and allergens with live tools over the full restaurant catalogue.",
  },
  {
    title: "Shape the order together",
    body: "Make it two. Swap a spicy dish for something milder. Clear it and start again. The cart updates right inside the conversation.",
  },
  {
    title: "Preview, confirm, then track",
    body: "Every order gets an itemised preview with fees, taxes and an ETA that separates prep time from travel time. Travel ETA needs your shared location; nothing moves until you confirm those exact items — orders are simulated and no payment is taken.",
  },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" className="relative scroll-mt-24 overflow-hidden bg-ink text-cream">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-40 top-0 h-[28rem] w-[28rem] rounded-full bg-coral/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 right-0 h-[26rem] w-[26rem] rounded-full bg-moss/30 blur-3xl"
      />

      <div className="container-editorial relative py-20 lg:py-28">
        <div className="grid gap-14 lg:grid-cols-12 lg:gap-12">
          {/* Steps */}
          <div className="lg:col-span-5">
            <SectionHeading
              tone="dark"
              eyebrow="How it works"
              title={
                <span id="how-it-works-heading">
                  From &ldquo;I&apos;m hungry&rdquo; to &ldquo;it&apos;s here&rdquo; —{" "}
                  <em className="text-coral-light">together.</em>
                </span>
              }
              description="No endless scrolling or twenty open tabs. Genie narrows the menu with you, one honest detail at a time."
            />

            <ol className="mt-10 space-y-7">
              {STEPS.map((step, index) => (
                <li key={step.title} className="flex gap-4 sm:gap-5">
                  <span className="flex flex-col items-center">
                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-cream/20 bg-cream/[0.06] font-display text-[0.95rem] italic text-coral-light">
                      0{index + 1}
                    </span>
                    {index < STEPS.length - 1 && (
                      <span className="mt-2 w-px flex-1 bg-gradient-to-b from-cream/20 to-transparent" aria-hidden="true" />
                    )}
                  </span>
                  <div className="pb-1">
                    <h3 className="font-display text-[1.35rem] font-medium leading-tight tracking-[-0.015em] text-cream">
                      {step.title}
                    </h3>
                    <p className="mt-1.5 max-w-md text-sm leading-relaxed text-cream/60">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          {/* Example conversation */}
          <div className="lg:col-span-7">
            <div className="relative rounded-[2.2rem] border border-cream/10 bg-cream/[0.05] p-5 shadow-float backdrop-blur-sm sm:p-7 lg:sticky lg:top-28">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-coral text-cream">
                    <Sparkles size={16} aria-hidden="true" />
                  </span>
                  <div>
                    <p className="font-display text-lg font-semibold leading-none tracking-[-0.02em] text-cream">
                      Genie
                    </p>
                    <p className="mt-1 text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-cream/50">
                      Example conversation
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-cream/15 px-3 py-1.5 text-[0.625rem] font-bold uppercase tracking-[0.14em] text-cream/70">
                  <span className="h-1.5 w-1.5 rounded-full bg-coral-light" aria-hidden="true" />
                  Example · Flow
                </span>
              </div>

              <ol className="mt-6 space-y-4">
                {DEMO_SCRIPT_STEPS.map((step, index) => (
                  <li key={step.user} className="space-y-2.5">
                    <div className="flex justify-end">
                      <p className="max-w-[88%] rounded-2xl rounded-br-md bg-coral px-4 py-2.5 text-sm font-medium leading-relaxed text-cream shadow-[0_14px_28px_-20px_rgba(217,85,43,0.9)] sm:max-w-[75%]">
                        {step.user}
                      </p>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <span
                        className={cn(
                          "mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                          index === DEMO_SCRIPT_STEPS.length - 1
                            ? "bg-cream/10 text-cream/50"
                            : "bg-cream/10 text-coral-light",
                        )}
                      >
                        <Sparkles size={13} aria-hidden="true" />
                      </span>
                      <p className="max-w-[92%] rounded-2xl rounded-tl-md border border-cream/10 bg-cream/[0.06] px-4 py-2.5 text-sm leading-relaxed text-cream/80">
                        {step.genie}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>

              <div className="mt-7 flex items-start gap-2.5 rounded-2xl border border-cream/10 bg-ink/40 px-4 py-3">
                <Info size={15} className="mt-0.5 shrink-0 text-coral-light" aria-hidden="true" />
                <p className="text-xs leading-relaxed text-cream/55">
                  An illustration of the conversation flow. On the Genie page, the live AI agent
                  answers and calls the real MCP commerce tools behind the same guardrails; nothing
                  is ordered until you confirm the preview.
                </p>
              </div>

              <div className="mt-6 flex flex-wrap gap-3">
                <Button to="/genie" variant="light">
                  Try it yourself
                  <ArrowRight size={16} aria-hidden="true" />
                </Button>
                <Button to="/restaurants" variant="outline-light">
                  Browse menus first
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
