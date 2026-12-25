import { Sparkles } from "lucide-react";

const TICKER_ITEMS = [
  "120 kitchens and 3,000 dishes",
  "Budget-first suggestions",
  "Spice levels 0–5, honestly marked",
  "Veg-friendly & Jain-friendly filters",
  "Allergen guardrails for 7 allergens",
  "One kitchen per cart",
  "Preview before you confirm",
  "Transparent prices in rupees",
  "Verified totals with delivery and tax",
];

function TickerRow() {
  return (
    <div className="flex shrink-0 items-center">
      {TICKER_ITEMS.map((item) => (
        <span key={item} className="flex items-center">
          <span className="whitespace-nowrap px-6 text-[0.8125rem] font-semibold tracking-[-0.005em] text-cream/85">
            {item}
          </span>
          <Sparkles size={13} className="shrink-0 text-coral-light" aria-hidden="true" />
        </span>
      ))}
    </div>
  );
}

/** Editorial marquee strip separating the hero from the discovery sections. */
export function Ticker() {
  return (
    <div className="relative overflow-hidden border-y border-cream/10 bg-ink py-3.5">
      <p className="sr-only">{TICKER_ITEMS.join(" · ")}</p>
      <div aria-hidden="true" className="flex w-max animate-marquee">
        <TickerRow />
        <TickerRow />
      </div>
    </div>
  );
}
