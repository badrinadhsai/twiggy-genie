import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { currentLocation, renderApp, seedSession } from "./renderApp";

async function apiFetch(token, path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(options.headers ?? {}),
    },
  });
  return { status: res.status, body: await res.json() };
}

async function placeOrderViaApi(token, dishId = "D1471", quantity = 1) {
  const added = await apiFetch(token, "/api/cart/items", {
    method: "POST",
    body: JSON.stringify({ dishId, quantity }),
  });
  expect(added.status).toBe(201);
  const preview = await apiFetch(token, "/api/orders/preview", { method: "POST", body: JSON.stringify({}) });
  expect(preview.status).toBe(200);
  const confirmationId = preview.body.preview.confirmationId;
  const placed = await apiFetch(token, "/api/orders", {
    method: "POST",
    body: JSON.stringify({ confirmationId }),
  });
  expect(placed.status).toBe(201);
  return placed.body.order;
}

describe("order tracking page (simulated lifecycle via API)", () => {
  it("asks guests to sign in", async () => {
    renderApp("/track");
    expect(await screen.findByText("Sign in to track your orders")).toBeInTheDocument();
    expect(screen.getByText(/Orders belong to your Twiggy Genie account/)).toBeInTheDocument();
    const main = screen.getByRole("main");
    expect(within(main).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
  });

  it("shows an empty state when the signed-in user has no orders", async () => {
    seedSession({ name: "Test User" });
    renderApp("/track");
    expect(await screen.findByText("No orders yet")).toBeInTheDocument();
    expect(
      screen.getByText(/Place a simulated order from checkout and it will appear here/),
    ).toBeInTheDocument();
  });

  it("renders the placed order with backend totals, address, timeline and simulation labels", async () => {
    const session = seedSession({ name: "Test User", address: "Flat 402, Lotus Residency, Bengaluru" });
    const order = await placeOrderViaApi(session.token, "D1471", 2);
    expect(order.id).toMatch(/^TG-TEST-/);
    expect(order.total).toBe(425);

    renderApp(`/track?order=${order.id}`);
    expect(await screen.findByRole("heading", { level: 2, name: "Order placed." })).toBeInTheDocument();
    expect(screen.getByText(`Order ${order.id}`)).toBeInTheDocument();
    expect(screen.getByText("Simulated ordering & tracking")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 1, name: "From kitchen to doorstep, step by step." }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Veg Hakka Noodles \(Special\)/)).toBeInTheDocument();
    expect(screen.getAllByText("₹425").length).toBeGreaterThan(0);
    expect(screen.getByText(/Flat 402, Lotus Residency/)).toBeInTheDocument();
    expect(screen.getByText("Not assigned (simulated order)")).toBeInTheDocument();
    expect(screen.getByText("Not taken — simulated order")).toBeInTheDocument();
    const timeline = screen.getByRole("list", { name: "Order status timeline" });
    expect(within(timeline).getByText("Placed")).toBeInTheDocument();

    const picker = screen.getByRole("group", { name: "Choose an order" });
    expect(within(picker).getByRole("button", { pressed: true })).toHaveTextContent(order.id);
  });

  it("advances the simulated lifecycle one valid state at a time until Delivered", async () => {
    const user = userEvent.setup();
    const session = seedSession({ name: "Test User" });
    const order = await placeOrderViaApi(session.token);
    renderApp(`/track?order=${order.id}`);
    await screen.findByRole("heading", { level: 2, name: "Order placed." });

    const advance = screen.getByRole("button", { name: "Advance simulation" });
    const expected = [
      "The kitchen accepted.",
      "Cooking is underway.",
      "Out for delivery.",
      "Delivered. Enjoy every bite.",
    ];
    for (const headline of expected) {
      await user.click(advance);
      expect(await screen.findByRole("heading", { level: 2, name: headline })).toBeInTheDocument();
    }

    await waitFor(() => expect(advance).toBeDisabled());
    expect(screen.getByRole("button", { name: "Cancel order" })).toBeDisabled();
    expect(screen.getByText("Delivered is the final stage for this simulated order.")).toBeInTheDocument();
    const timeline = screen.getByRole("list", { name: "Order status timeline" });
    for (const label of ["Placed", "Accepted", "Preparing", "Out for delivery", "Delivered"]) {
      expect(within(timeline).getByText(label)).toBeInTheDocument();
    }

    const fetched = await apiFetch(session.token, `/api/orders/${order.id}`);
    expect(fetched.body.order.status).toBe("DELIVERED");
    expect(fetched.body.order.statusHistory).toHaveLength(5);
  });

  it("cancels while Placed after confirmation and locks the controls", async () => {
    const user = userEvent.setup();
    const session = seedSession({ name: "Test User" });
    const order = await placeOrderViaApi(session.token);
    renderApp(`/track?order=${order.id}`);
    await screen.findByRole("heading", { level: 2, name: "Order placed." });

    await user.click(screen.getByRole("button", { name: "Cancel order" }));
    const dialog = await screen.findByRole("dialog", { name: "Cancel this order?" });
    expect(within(dialog).getByText(new RegExp(order.id))).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Keep order" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("heading", { level: 2, name: "Order placed." })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancel order" }));
    const confirm = await screen.findByRole("dialog", { name: "Cancel this order?" });
    await user.click(within(confirm).getByRole("button", { name: "Yes, cancel order" }));

    expect(await screen.findByRole("heading", { level: 2, name: "Order cancelled." })).toBeInTheDocument();
    expect(await screen.findAllByText("Order cancelled")).not.toHaveLength(0);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Advance simulation" })).toBeDisabled(),
    );
    expect(screen.getByRole("button", { name: "Cancel order" })).toBeDisabled();
    expect(
      screen.getByText("Cancelled orders can't be advanced or cancelled again — place a new order to walk through the flow."),
    ).toBeInTheDocument();

    const fetched = await apiFetch(session.token, `/api/orders/${order.id}`);
    expect(fetched.body.order.status).toBe("CANCELLED");
    expect(fetched.body.order.statusHistory.at(-1).status).toBe("CANCELLED");
  });

  it("disables cancellation once the kitchen starts Preparing", async () => {
    const user = userEvent.setup();
    const session = seedSession({ name: "Test User" });
    const order = await placeOrderViaApi(session.token);
    renderApp(`/track?order=${order.id}`);
    await screen.findByRole("heading", { level: 2, name: "Order placed." });

    await user.click(screen.getByRole("button", { name: "Advance simulation" }));
    await screen.findByRole("heading", { level: 2, name: "The kitchen accepted." });
    await user.click(screen.getByRole("button", { name: "Advance simulation" }));
    await screen.findByRole("heading", { level: 2, name: "Cooking is underway." });

    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel order" })).toBeDisabled());
    expect(
      screen.getByText("Cancellation is closed from Preparing onwards — the kitchen is already cooking or the simulated rider is on the way."),
    ).toBeInTheDocument();
  });

  it("lets the owner switch between their orders and keeps order state server-side", async () => {
    const user = userEvent.setup();
    const session = seedSession({ name: "Test User" });
    const first = await placeOrderViaApi(session.token, "D1471", 1);
    const advanced = await apiFetch(session.token, `/api/orders/${first.id}/simulate`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    expect(advanced.body.order.status).toBe("ACCEPTED");
    const second = await placeOrderViaApi(session.token, "D1472", 1);
    expect(second.id).not.toBe(first.id);

    renderApp("/track");
    // Latest order is selected by default.
    expect(await screen.findByRole("heading", { level: 2, name: "Order placed." })).toBeInTheDocument();
    expect(screen.getByText(`Order ${second.id}`)).toBeInTheDocument();

    const picker = screen.getByRole("group", { name: "Choose an order" });
    const firstButton = within(picker).getByRole("button", { name: new RegExp(first.id) });
    await user.click(firstButton);

    expect(await screen.findByRole("heading", { level: 2, name: "The kitchen accepted." })).toBeInTheDocument();
    expect(currentLocation()).toBe(`/track?order=${first.id}`);
    expect(screen.getByText(`Order ${first.id}`)).toBeInTheDocument();
  });
});
