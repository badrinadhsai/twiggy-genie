import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { currentLocation, renderApp, seedCart, seedSession } from "./renderApp";

afterEach(() => {
  delete navigator.geolocation;
});

function stubGeolocation(implementation) {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition: vi.fn(implementation) },
  });
}

async function waitForRestaurant(name, slug) {
  await screen.findByRole("heading", { level: 1, name });
  return screen.findByRole("heading", { level: 2, name: new RegExp(`What's cooking at\\s*${name}`) });
}

function menuSectionOf(heading) {
  return heading.closest("section");
}

function etaPanel() {
  return screen
    .getByRole("heading", { level: 2, name: "ETA = preparation time + estimated travel time" })
    .closest("section");
}

async function apiGet(token, path) {
  const res = await fetch(path, { headers: { Authorization: `Bearer ${token}` } });
  return (await res.json()).cart;
}

describe("restaurant menu page (API-backed kitchen + menu)", () => {
  it("renders the real kitchen profile, dataset flags, ETA panel and dish details", async () => {
    renderApp("/restaurants/r059-grill-cafe-59");
    await waitForRestaurant("Grill Cafe 59");

    expect(screen.getByText("Open now")).toBeInTheDocument();
    expect(screen.getByText("R059 · Chinese")).toBeInTheDocument();
    expect(screen.getByText("Veg-friendly menu")).toBeInTheDocument();
    expect(screen.getByText("Chinese in Pune · 25 dishes from ₹184")).toBeInTheDocument();

    const about = screen.getByRole("region", { name: "About this kitchen" });
    expect(within(about).getByText("Chinese favourites in Pune, cooked fresh.")).toBeInTheDocument();
    expect(within(about).getByText("17 vegetarian")).toBeInTheDocument();
    expect(within(about).getByText("4 non-veg")).toBeInTheDocument();
    expect(within(about).getByText("4 egg")).toBeInTheDocument();
    expect(within(about).getByText(/displayed as plain text only/)).toBeInTheDocument();
    expect(screen.getAllByText("10:00 – 23:00").length).toBeGreaterThan(0);

    const eta = etaPanel();
    expect(eta).toHaveTextContent(
      "30 min prep · Travel ETA needs an address — share your location to add travel time.",
    );
    expect(within(eta).getByRole("button", { name: "Use my location for travel ETA" })).toBeEnabled();

    const group = screen.getByRole("group", { name: "Filter menu by dish type" });
    expect(within(group).getAllByRole("button")).toHaveLength(4);
    expect(within(group).getByRole("button", { name: /^All dishes/ })).toHaveAttribute("aria-pressed", "true");

    // Dish info comes from real dataset fields (D1459 Kung Pao Chicken (Combo)).
    const chicken = screen
      .getAllByRole("button", { name: "Add Kung Pao Chicken (Combo) to cart" })[0]
      .closest("article");
    expect(within(chicken).getByText("Contains Peanut, Soy")).toBeInTheDocument();
    expect(within(chicken).getByText(/^\d+ min prep$/)).toBeInTheDocument();
    expect(within(chicken).getAllByText("Non-vegetarian", { selector: "span" }).length).toBeGreaterThan(0);
  });

  it("filters the menu by real veg_type tabs and gives a graceful Jain-friendly empty state at R059", async () => {
    const user = userEvent.setup();
    renderApp("/restaurants/r059-grill-cafe-59");
    const heading = await waitForRestaurant("Grill Cafe 59");
    const menu = menuSectionOf(heading);

    expect(menu).toHaveTextContent("25 of 25 dishes");
    expect(within(menu).getAllByRole("button", { name: /^Add .* to cart$/ })).toHaveLength(25);

    const group = screen.getByRole("group", { name: "Filter menu by dish type" });
    await user.click(within(group).getByRole("button", { name: /^Veg/ }));
    expect(menu).toHaveTextContent("17 of 25 dishes · Veg");
    expect(within(menu).getAllByRole("button", { name: /^Add .* to cart$/ })).toHaveLength(17);
    expect(within(menu).queryByRole("button", { name: /^Add .*(Kung Pao Chicken|Egg Fried Rice).* to cart$/ })).not.toBeInTheDocument();
    expect(within(menu).getByRole("button", { name: "Add Schezwan Fried Rice (Combo) to cart" })).toBeInTheDocument();

    await user.click(within(group).getByRole("button", { name: /^Non-veg/ }));
    expect(menu).toHaveTextContent("4 of 25 dishes · Non-veg");
    expect(within(menu).getAllByRole("button", { name: /^Add .* to cart$/ })).toHaveLength(4);

    await user.click(within(group).getByRole("button", { name: /^Egg/ }));
    expect(menu).toHaveTextContent("4 of 25 dishes · Egg");
    expect(within(menu).getAllByRole("button", { name: /^Add .* to cart$/ })).toHaveLength(4);

    await user.click(within(group).getByRole("button", { name: /^All dishes/ }));
    const jainToggle = screen.getByRole("button", { name: "Jain-friendly only" });
    expect(jainToggle).toHaveAttribute("aria-pressed", "false");
    await user.click(jainToggle);
    expect(jainToggle).toHaveAttribute("aria-pressed", "true");
    expect(menu).toHaveTextContent("Jain-friendly only");
    expect(within(menu).queryAllByRole("button", { name: /^Add .* to cart$/ })).toHaveLength(0);
    expect(menu).toHaveTextContent(/0 of 25 dishes/);
  });

  it("sends guests to sign in before adding a dish to a server cart", async () => {
    const user = userEvent.setup();
    renderApp("/restaurants/r059-grill-cafe-59");
    await waitForRestaurant("Grill Cafe 59");

    await user.click(screen.getByRole("button", { name: "Add Schezwan Fried Rice (Combo) to cart" }));
    await waitFor(() => expect(currentLocation()).toBe("/login"));
    expect(screen.getByText("Sign in to start your cart")).toBeInTheDocument();
    expect(screen.getByText("Carts are saved to your Twiggy Genie account.")).toBeInTheDocument();
  });

  it("adds a real dish, steps quantity, updates the server cart drawer and removes it", async () => {
    const user = userEvent.setup();
    const session = seedSession({ name: "Test User" });
    renderApp("/restaurants/r059-grill-cafe-59");
    await waitForRestaurant("Grill Cafe 59");
    await screen.findByRole("link", { name: /Open profile for Test User/ });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Open cart, empty" })).toBeInTheDocument(),
    );

    await user.click(screen.getByRole("button", { name: "Add Schezwan Fried Rice (Combo) to cart" }));
    expect((await screen.findAllByText("Schezwan Fried Rice (Combo) added to cart")).length).toBeGreaterThan(0);
    const cartButton = await screen.findByRole("button", { name: "Open cart, 1 item" });

    const stepper = screen.getByRole("group", { name: "Quantity for Schezwan Fried Rice (Combo)" });
    expect(within(stepper).getByLabelText("1 in cart")).toBeInTheDocument();
    // 1 × ₹231 + ₹39 delivery + 5% tax (₹12) = ₹282.
    expect(screen.getByText(/1 item from Grill Cafe 59 in your cart · ₹282/)).toBeInTheDocument();
    let cart = await apiGet(session.token, "/api/cart");
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0]).toMatchObject({ dishId: "D1472", qty: 1 });

    await user.click(
      within(stepper).getByRole("button", { name: "Increase quantity of Schezwan Fried Rice (Combo)" }),
    );
    await waitFor(() =>
      expect(screen.getByText(/2 items from Grill Cafe 59 in your cart · ₹524/)).toBeInTheDocument(),
    );
    expect(within(stepper).getByLabelText("2 in cart")).toBeInTheDocument();
    cart = await apiGet(session.token, "/api/cart");
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0]).toMatchObject({ dishId: "D1472", qty: 2 });

    await user.click(cartButton);
    const dialog = await screen.findByRole("dialog", { name: "Your cart" });
    expect(within(dialog).getByText("Grill Cafe 59")).toBeInTheDocument();
    expect(dialog).toHaveTextContent("Item total");
    // 2 × ₹231 = ₹462 + ₹39 delivery + ₹23 tax = ₹524.
    expect(dialog).toHaveTextContent("₹462");
    expect(dialog).toHaveTextContent("₹39");
    expect(dialog).toHaveTextContent("₹23");
    expect(dialog).toHaveTextContent("₹524");
    expect(within(dialog).getByRole("link", { name: "Review order" })).toHaveAttribute("href", "/checkout");

    await user.click(
      within(dialog).getByRole("button", { name: "Remove Schezwan Fried Rice (Combo) from cart" }),
    );
    expect(await within(dialog).findByText("Your cart is empty")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Open cart, empty" })).toBeInTheDocument(),
    );
    cart = await apiGet(session.token, "/api/cart");
    expect(cart.items).toEqual([]);
  });

  it("surfaces the backend diet guardrail as a toast and keeps the cart unchanged", async () => {
    const user = userEvent.setup();
    const session = seedSession({ name: "Vegetarian User", diet: "veg" });
    renderApp("/restaurants/r059-grill-cafe-59");
    await waitForRestaurant("Grill Cafe 59");
    await screen.findByRole("link", { name: /Open profile for Vegetarian User/ });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Open cart, empty" })).toBeInTheDocument(),
    );

    await user.click(
      screen.getAllByRole("button", { name: "Add Kung Pao Chicken (Combo) to cart" })[0],
    );
    expect(await screen.findByText("Not allowed by your diet preference")).toBeInTheDocument();
    expect(
      screen.getByText("Kung Pao Chicken (Combo) is not vegetarian."),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Open cart, empty" })).toBeInTheDocument(),
    );
    const cart = await apiGet(session.token, "/api/cart");
    expect(cart.items).toEqual([]);
  });

  it("surfaces the backend allergen guardrail as a toast and keeps the cart unchanged", async () => {
    const user = userEvent.setup();
    const session = seedSession({ name: "Allergic User", allergens: ["peanut"] });
    renderApp("/restaurants/r059-grill-cafe-59");
    await waitForRestaurant("Grill Cafe 59");
    await screen.findByRole("link", { name: /Open profile for Allergic User/ });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Open cart, empty" })).toBeInTheDocument(),
    );

    await user.click(
      screen.getAllByRole("button", { name: "Add Kung Pao Chicken (Combo) to cart" })[0],
    );
    expect(await screen.findByText("Contains one of your allergens")).toBeInTheDocument();
    expect(
      screen.getByText("Kung Pao Chicken (Combo) contains peanut, which is on your allergen list."),
    ).toBeInTheDocument();
    const cart = await apiGet(session.token, "/api/cart");
    expect(cart.items).toEqual([]);
  });

  it("asks before replacing a cart from another kitchen, keeps it, then starts fresh via the API", async () => {
    const user = userEvent.setup();
    const session = seedSession({ name: "Test User" });
    seedCart(null, [{ dishId: "D0005", quantity: 1 }]);
    renderApp("/restaurants/r059-grill-cafe-59");
    await waitForRestaurant("Grill Cafe 59");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Open cart, 1 item" })).toBeInTheDocument(),
    );

    await user.click(screen.getByRole("button", { name: "Add Schezwan Fried Rice (Combo) to cart" }));
    let dialog = await screen.findByRole("dialog", { name: "Start a fresh cart?" });
    expect(within(dialog).getByText(/keeps one restaurant per order/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Keep current cart" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Open cart, 1 item" })).toBeInTheDocument();
    let cart = await apiGet(session.token, "/api/cart");
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0]).toMatchObject({ dishId: "D0005", qty: 1 });

    await user.click(screen.getByRole("button", { name: "Add Schezwan Fried Rice (Combo) to cart" }));
    dialog = await screen.findByRole("dialog", { name: "Start a fresh cart?" });
    await user.click(within(dialog).getByRole("button", { name: "Start fresh cart" }));
    expect((await screen.findAllByText("Fresh cart started")).length).toBeGreaterThan(0);
    await waitFor(async () => {
      const next = await apiGet(session.token, "/api/cart");
      expect(next.items).toHaveLength(1);
      expect(next.items[0]).toMatchObject({ dishId: "D1472", qty: 1 });
    });

    await user.click(screen.getByRole("button", { name: "Open cart, 1 item" }));
    const drawer = await screen.findByRole("dialog", { name: "Your cart" });
    expect(within(drawer).getByText("Grill Cafe 59")).toBeInTheDocument();
    expect(within(drawer).queryByText(/Chaat Hub 1/)).not.toBeInTheDocument();
  });

  it("shows a closed kitchen banner and blocks adding dishes from closed restaurants", async () => {
    renderApp("/restaurants/r013-spice-junction-13");
    await waitForRestaurant("Spice Junction 13");

    expect(screen.getAllByText("Closed now").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Spice Junction 13 is closed right now/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /^Add .* to cart$/ })).not.toBeInTheDocument();
    const closedButtons = screen.getAllByRole("button", { name: "Closed" });
    expect(closedButtons.length).toBeGreaterThan(0);
    for (const button of closedButtons) expect(button).toBeDisabled();
  });

  it("computes travel ETA from shared location and can clear the shared location", async () => {
    const user = userEvent.setup();
    stubGeolocation((success) =>
      success({ coords: { latitude: 18.5204, longitude: 73.8567 } }),
    );
    renderApp("/restaurants/r059-grill-cafe-59");
    await waitForRestaurant("Grill Cafe 59");

    let eta = etaPanel();
    expect(eta).toHaveTextContent(
      "30 min prep · Travel ETA needs an address — share your location to add travel time.",
    );

    await user.click(within(eta).getByRole("button", { name: "Use my location for travel ETA" }));
    await waitFor(() => expect(etaPanel()).toHaveTextContent(/About \d+ min for a full order/));
    eta = etaPanel();
    expect(eta).toHaveTextContent(/min prep \(longest dish\) \+ ~\d+ min travel/);
    expect(within(eta).getByText("Location shared for this tab")).toBeInTheDocument();

    await user.click(within(eta).getByRole("button", { name: "Clear shared location" }));
    await waitFor(() =>
      expect(etaPanel()).toHaveTextContent(
        "30 min prep · Travel ETA needs an address — share your location to add travel time.",
      ),
    );
  });

  it("reports a denied location permission without breaking the menu", async () => {
    const user = userEvent.setup();
    stubGeolocation((_success, failure) => failure({ code: 1 }));
    renderApp("/restaurants/r059-grill-cafe-59");
    await waitForRestaurant("Grill Cafe 59");

    const eta = etaPanel();
    await user.click(within(eta).getByRole("button", { name: "Use my location for travel ETA" }));
    expect(
      await within(eta).findByText(/Location permission was denied|Location is not available/i),
    ).toBeInTheDocument();
    expect(eta).toHaveTextContent("30 min prep");
  });
});
