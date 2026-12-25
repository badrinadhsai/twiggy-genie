import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { currentLocation, renderApp, seedSession } from "./renderApp";
import { agentTextEvents, queueGenieTurn } from "./mockBackend";
import { PROMPT_CHIPS } from "../data/geniePrompts";

async function waitForHome() {
  return screen.findByRole("heading", {
    level: 1,
    name: "Good food begins with a conversation.",
  });
}

describe("home page (API-backed catalogue)", () => {
  it("renders the hero, live API stats, prompt chips and primary navigation", async () => {
    renderApp("/");
    await waitForHome();
    const main = screen.getByRole("main");

    expect(
      within(main).getByText(
        /Tell Genie what you're craving\. Your preferences, budget and dietary needs are always part of the conversation\./,
      ),
    ).toBeInTheDocument();

    const stats = [
      ["restaurants across 6 cities", "120"],
      ["dishes to explore across live menus", "3,000"],
      ["cuisines to wander through", "08"],
      ["payments charged — simulated orders", "00"],
    ];
    for (const [label, value] of stats) {
      expect(within(main).getByText(label).parentElement).toHaveTextContent(`${value}${label}`);
    }

    // The illustrative preview uses a real API dish (D1472, Grill Cafe 59).
    expect(within(main).getByText("Something spicy, vegetarian, under ₹300.")).toBeInTheDocument();
    expect(within(main).getAllByText("Schezwan Fried Rice (Combo)").length).toBeGreaterThan(0);
    expect(within(main).getByText("Grill Cafe 59 · fiery")).toBeInTheDocument();
    expect(within(main).getByText("Try it live")).toBeInTheDocument();
    expect(within(main).getByRole("link", { name: "Continue in Genie" })).toHaveAttribute(
      "href",
      `/genie?q=${encodeURIComponent("I want spicy vegetarian food under ₹300.")}`,
    );
    expect(
      within(main).queryByText(/scripted demo|demo chat|full build|Phase 3/i),
    ).not.toBeInTheDocument();

    const nav = screen.getByRole("navigation", { name: "Primary" });
    expect(within(nav).getByRole("link", { name: "Discover" })).toHaveAttribute("href", "/#discover");
    expect(within(nav).getByRole("link", { name: "Restaurants" })).toHaveAttribute("href", "/restaurants");
    expect(within(nav).getByRole("link", { name: "How it works" })).toHaveAttribute("href", "/#how-it-works");
    expect(within(nav).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
    expect(within(nav).getByRole("link", { name: /Talk to Genie/ })).toHaveAttribute("href", "/genie");
    expect(within(nav).getByRole("button", { name: "Open cart, empty" })).toBeInTheDocument();

    for (const chip of PROMPT_CHIPS) {
      const link = within(main).getByTitle(chip.prompt);
      expect(link).toHaveTextContent(chip.label);
      expect(link).toHaveAttribute("href", `/genie?q=${encodeURIComponent(chip.prompt)}`);
    }
    expect(
      within(main).getByText(
        /open Genie with a live AI model over real menus and accounts/i,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Orders & account")).toBeInTheDocument();
    expect(screen.queryByText(/scripted Genie|Sign in \(demo\)|Preview & demo/i)).not.toBeInTheDocument();
  });

  it("labels the home-page conversation flow as an example and points to the live agent", async () => {
    renderApp("/");
    await waitForHome();
    const how = document.getElementById("how-it-works");
    expect(how).toBeTruthy();
    expect(within(how).getByText("Example conversation")).toBeInTheDocument();
    expect(
      within(how).getByText(
        /On the Genie page, the live AI agent answers and calls the real MCP commerce tools/,
      ),
    ).toBeInTheDocument();
    expect(
      within(how).queryByText(/scripted demo|scripted rules|not live AI/i),
    ).not.toBeInTheDocument();
  });

  it("sends a hero craving straight into the Genie chat as the first message", async () => {
    const user = userEvent.setup();
    seedSession({ name: "Aarav Sharma", allergens: [] });
    queueGenieTurn(() => agentTextEvents("Here are some chicken biryani options from the API catalogue."));
    renderApp("/");
    await waitForHome();

    const search = screen.getByRole("search", { name: "Ask Genie for food" });
    await user.type(within(search).getByLabelText("What are you craving?"), "I want chicken biryani.");
    await user.click(within(search).getByRole("button", { name: "Ask Genie" }));

    expect(currentLocation()).toMatch(/^\/genie/);
    const log = await screen.findByRole("log", { name: "Conversation with Genie" });
    expect(await within(log).findByText("I want chicken biryani.")).toBeInTheDocument();
    expect(
      await within(log).findByText("Here are some chicken biryani options from the API catalogue."),
    ).toBeInTheDocument();
  });

  it("filters discovered dishes from the API catalogue and adds one to the server cart", async () => {
    const user = userEvent.setup();
    seedSession({ name: "Aarav Sharma", diet: "nonveg", allergens: [] });
    renderApp("/");
    await waitForHome();
    await screen.findByRole("link", { name: /Open profile for Aarav Sharma/ });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Open cart, empty" })).toBeInTheDocument(),
    );

    const discover = document.getElementById("discover");
    expect(discover).toBeTruthy();
    await user.click(within(discover).getByRole("button", { name: "Under ₹300" }));
    expect(
      await within(discover).findByText(/Top-rated dishes under ₹300, peanut-free, from open kitchens\./),
    ).toBeInTheDocument();

    const addButtons = within(discover).getAllByRole("button", { name: /^Add .* to cart$/ });
    expect(addButtons.length).toBeGreaterThan(0);
    await user.click(addButtons[0]);

    expect(await screen.findByText(/added to cart/)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Open cart, 1 item" })).toBeInTheDocument(),
    );
  });

  it("links featured kitchens to their API-backed menus", async () => {
    renderApp("/");
    await waitForHome();
    const link = await screen.findByRole("link", { name: "View Grill Cafe 59 menu" });
    expect(link).toHaveAttribute("href", "/restaurants/r059-grill-cafe-59");
    expect(screen.getByRole("link", { name: "See all 120 kitchens" })).toHaveAttribute("href", "/restaurants");
  });

  it("opens and closes the mobile menu", async () => {
    const user = userEvent.setup();
    renderApp("/");
    await waitForHome();

    await user.click(screen.getByRole("button", { name: "Open menu" }));
    const menu = document.getElementById("mobile-menu");
    expect(menu).toBeTruthy();
    expect(within(menu).getByRole("link", { name: /Track orders/ })).toHaveAttribute("href", "/track");
    expect(within(menu).getByRole("link", { name: /Track orders/ }).textContent).toMatch(/Track orders/);

    await user.click(screen.getByRole("button", { name: "Close menu" }));
    await waitFor(() => expect(document.getElementById("mobile-menu")).toBeNull());
  });

  it("shows an empty state from the API 404 for an unknown restaurant slug", async () => {
    renderApp("/restaurants/not-a-real-kitchen");
    expect(await screen.findByText("We couldn't find that kitchen")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to restaurants/ })).toHaveAttribute("href", "/restaurants");
  });
});
