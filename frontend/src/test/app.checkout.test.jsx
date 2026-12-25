import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { currentLocation, renderApp, seedCart, seedSession } from "./renderApp";

async function apiGet(token, path) {
  const res = await fetch(path, { headers: { Authorization: `Bearer ${token}` } });
  return { status: res.status, body: await res.json() };
}

async function waitForPreviewReady() {
  const button = await screen.findByRole("button", { name: /Confirm & place order|Approve .* & place order/ });
  await waitFor(() => expect(button).toBeEnabled(), { timeout: 3000 });
  return button;
}

describe("checkout page (server preview, confirmation and placement)", () => {
  it("asks guests to sign in", async () => {
    renderApp("/checkout");
    expect(await screen.findByText("Sign in to review your order")).toBeInTheDocument();
    expect(screen.getByText(/Carts and order previews belong to your Twiggy Genie account/)).toBeInTheDocument();
  });

  it("shows an empty state for a signed-in user with an empty server cart", async () => {
    seedSession({ name: "Test User" });
    renderApp("/checkout");
    expect(await screen.findByText("Your cart is empty")).toBeInTheDocument();
    expect(screen.getByText(/Add a dish or two from a menu/)).toBeInTheDocument();
  });

  it("renders the server preview for a seeded cart with backend totals and confirmation", async () => {
    seedSession({ name: "Test User" });
    seedCart(null, [{ dishId: "D1472", quantity: 2 }]);
    renderApp("/checkout");

    const button = await waitForPreviewReady();
    expect(screen.getByText("Order summary")).toBeInTheDocument();
    expect(await screen.findByText(/Price locked at .* and valid until/)).toBeInTheDocument();

    // 2 × ₹231 = ₹462 + ₹39 delivery + 5% tax (₹23) = ₹524.
    expect(screen.getAllByText("₹524").length).toBeGreaterThan(0);
    expect(screen.getAllByText("₹462").length).toBeGreaterThan(0);
    expect(screen.getAllByText("₹39").length).toBeGreaterThan(0);
    expect(screen.getAllByText("₹23").length).toBeGreaterThan(0);
    expect(screen.getByText(/Schezwan Fried Rice \(Combo\)/)).toBeInTheDocument();
    expect(screen.getAllByText(/Grill Cafe 59/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Flat 402, Lotus Residency, HSR Layout, Bengaluru 560102/)).toBeInTheDocument();
    expect(screen.getByText(/^\d+ min prep$/)).toBeInTheDocument();
    expect(button).toHaveTextContent("Confirm & place order");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("places an order after explicit modal confirmation, clears the cart and opens tracking", async () => {
    const user = userEvent.setup();
    const session = seedSession({ name: "Test User" });
    seedCart(null, [{ dishId: "D1472", quantity: 2 }]);
    renderApp("/checkout");

    const confirm = await waitForPreviewReady();
    await user.click(confirm);
    const dialog = await screen.findByRole("dialog", { name: "Place this order?" });
    expect(within(dialog).getByText(/valid once and expires automatically/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Back to preview" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(currentLocation()).toBe("/checkout");

    await user.click(screen.getByRole("button", { name: "Confirm & place order" }));
    const confirmDialog = await screen.findByRole("dialog", { name: "Place this order?" });
    await user.click(within(confirmDialog).getByRole("button", { name: "Place order" }));

    // Success appears only after the backend confirms placement.
    const success = await screen.findByTestId("order-success-modal");
    expect(within(success).getByRole("heading", { name: "Order placed successfully!" })).toBeInTheDocument();
    expect(within(success).getByTestId("order-success-id")).toHaveTextContent(/^TG-TEST-/);
    expect(currentLocation()).toBe("/checkout");

    await user.click(within(success).getByRole("button", { name: "Track Order" }));
    await waitFor(() => expect(currentLocation()).toMatch(/^\/track\?order=TG-TEST-/), { timeout: 3000 });
    expect(await screen.findByRole("heading", { level: 2, name: "Order placed." })).toBeInTheDocument();
    expect(screen.getByText(/^Order TG-TEST-/)).toBeInTheDocument();
    expect(screen.getByText("Order updates")).toBeInTheDocument();

    const cart = await apiGet(session.token, "/api/cart");
    expect(cart.body.cart.items).toEqual([]);
    const orders = await apiGet(session.token, "/api/orders");
    expect(orders.body.data).toHaveLength(1);
    expect(orders.body.data[0]).toMatchObject({ status: "PLACED", total: 524, subtotal: 462, deliveryFee: 39, taxes: 23 });
  });

  it("requires renewed explicit approval above ₹2,000 before placing", async () => {
    const user = userEvent.setup();
    const session = seedSession({ name: "Test User" });
    seedCart(null, [{ dishId: "D1472", quantity: 9 }]);
    renderApp("/checkout");

    const approve = await waitForPreviewReady();
    expect(approve).toHaveTextContent("Approve ₹2,183 & place order");
    expect(screen.getByText("Above ₹2,000.")).toBeInTheDocument();
    // 9 × ₹231 = ₹2,079 + free delivery + 5% tax (₹104) = ₹2,183.
    expect(screen.getAllByText("₹2,183").length).toBeGreaterThan(0);

    await user.click(approve);
    const dialog = await screen.findByRole("dialog", { name: "Approve this order total?" });
    expect(within(dialog).getAllByText(/explicit approval/).length).toBeGreaterThan(0);
    await user.click(within(dialog).getByRole("button", { name: "Approve & place order" }));

    const success = await screen.findByTestId("order-success-modal");
    expect(within(success).getByTestId("order-success-id")).toHaveTextContent(/^TG-TEST-/);
    const ordersImmediately = await apiGet(session.token, "/api/orders");
    expect(ordersImmediately.body.data).toHaveLength(1);
    await user.click(within(success).getByRole("button", { name: "Track Order" }));

    await waitFor(() => expect(currentLocation()).toMatch(/^\/track\?order=TG-TEST-/), { timeout: 3000 });
    await screen.findByRole("heading", { level: 2, name: "Order placed." });

    const orders = await apiGet(session.token, "/api/orders");
    expect(orders.body.data).toHaveLength(1);
    expect(orders.body.data[0].total).toBe(2183);
    expect(orders.body.data[0].status).toBe("PLACED");
  });

  it("clears the server cart only after confirming in the cart-clear dialog", async () => {
    const user = userEvent.setup();
    const session = seedSession({ name: "Test User" });
    seedCart(null, [{ dishId: "D1471", quantity: 1 }]);
    renderApp("/checkout");

    const clearTrigger = await screen.findByRole("button", { name: "Clear cart" });
    await waitFor(() => expect(clearTrigger).toBeEnabled());

    await user.click(clearTrigger);
    const dialog = await screen.findByRole("dialog", { name: "Clear your cart?" });
    await user.click(within(dialog).getByRole("button", { name: "Keep items" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("Order summary")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear cart" }));
    const confirm = await screen.findByRole("dialog", { name: "Clear your cart?" });
    await user.click(within(confirm).getByRole("button", { name: "Clear cart" }));

    expect(await screen.findByText("Your cart is empty")).toBeInTheDocument();
    const cart = await apiGet(session.token, "/api/cart");
    expect(cart.body.cart.items).toEqual([]);
  });

  it("shows the backend guardrail error when a saved cart conflicts with the profile and disables placement", async () => {
    seedSession({ name: "Test User", diet: "veg" });
    seedCart(null, [{ dishId: "D1459", quantity: 1 }]);
    renderApp("/checkout");

    expect(await screen.findByText("This order couldn't be prepared.")).toBeInTheDocument();
    expect(screen.getAllByText(/not vegetarian/i).length).toBeGreaterThan(0);
    const button = screen.getByRole("button", { name: "Confirm & place order" });
    expect(button).toBeDisabled();
    expect(screen.queryByText(/Price locked at/)).not.toBeInTheDocument();
  });

  it("prevents duplicate order submissions from the confirmation dialog", async () => {
    const user = userEvent.setup();
    const session = seedSession({ name: "Test User" });
    seedCart(null, [{ dishId: "D1472", quantity: 2 }]);
    renderApp("/checkout");

    const confirm = await waitForPreviewReady();
    await user.click(confirm);
    const dialog = await screen.findByRole("dialog", { name: "Place this order?" });
    const place = within(dialog).getByRole("button", { name: "Place order" });
    await user.click(place);
    // A second click while placement is in flight must not submit again.
    await user.click(place);

    const success = await screen.findByTestId("order-success-modal");
    expect(within(success).getByTestId("order-success-id")).toHaveTextContent(/^TG-TEST-/);
    await waitFor(async () => {
      const orders = await apiGet(session.token, "/api/orders");
      expect(orders.body.data).toHaveLength(1);
    });
  });
});
