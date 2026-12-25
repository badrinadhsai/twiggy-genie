/**
 * Prompt chips shown on the home page and inside the Genie chat.
 * `label` is what the chip displays; `prompt` is the message sent to the
 * Genie agent.
 */
export const PROMPT_CHIPS = [
  {
    label: "Find spicy vegetarian food",
    prompt: "I want spicy vegetarian food under ₹300.",
  },
  {
    label: "Something delicious under ₹300",
    prompt: "Something delicious under ₹300.",
  },
  {
    label: "Jain-friendly lunch nearby",
    prompt: "Jain-friendly lunch nearby.",
  },
  {
    label: "I want chicken biryani",
    prompt: "I want chicken biryani.",
  },
];

/**
 * Illustrative example flow shown on the home page ("Example conversation")
 * and checked by the legacy scripted-engine tests. The Genie page itself uses
 * the live AI agent. The strings match the legacy engine output over the real
 * competition dataset so the home page labels the flow honestly as an example.
 */
export const DEMO_SCRIPT_STEPS = [
  {
    user: "I want spicy vegetarian food under ₹300.",
    genie:
      "I'll look for vegetarian options with a little extra spice, within your budget. Here are 3 vegetarian plates with real heat (spice level 3+), all under ₹300. Allergen check done too.",
  },
  {
    user: "Make it two.",
    genie: "Done — 2 × Schezwan Fried Rice (Combo) (₹462) from Grill Cafe 59 is in your cart.",
  },
  {
    user: "Swap for something less spicy.",
    genie:
      "Swapped — Schezwan Fried Rice (Combo) is out and Veg Hakka Noodles (Special) (medium) is in, same quantity of 2. ₹94 less overall, still vegetarian.",
  },
  {
    user: "Place the order.",
    genie:
      "Let me pull the whole order together for you. Here's your order preview from Grill Cafe 59 — 2 items, ₹425 all in, with about 12 min of kitchen prep. Travel ETA needs your address — share your location at checkout to add travel time. Nothing is placed yet. If it looks right, tap “Confirm order”.",
  },
];
