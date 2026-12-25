import { describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { currentLocation, renderApp, seedCart, seedSession } from "./renderApp";
import { PROMPT_CHIPS } from "../data/geniePrompts";
import {
  agentTextEvents,
  agentToolEvents,
  createMockGeniePreview,
  getMockState,
  mockFetch,
  queueGenieTurn,
  setMockGenieStatus,
} from "./mockBackend";

function chatLog() {
  return screen.getByRole("log", { name: "Conversation with Genie" });
}

function activity() {
  return screen.getByRole("region", { name: "Order activity" });
}

function liveCart() {
  return screen.getByRole("region", { name: "Your cart summary" });
}

function suggestions() {
  return screen.getByRole("group", { name: "Suggested prompts" });
}

async function openGenie() {
  return screen.findByRole("log", { name: "Conversation with Genie" });
}

async function apiJson(path, token) {
  const res = await fetch(`/api${path}`, { headers: { Authorization: `Bearer ${token}` } });
  return res.json();
}

async function apiCart(token) {
  return (await apiJson("/cart", token)).cart;
}

function simpleItems(cart) {
  return (cart.items ?? []).map((item) => ({ dishId: item.dishId, qty: item.qty }));
}

async function sendMessage(text) {
  const user = userEvent.setup();
  // The composer unlocks once GET /api/genie/status reports a configured agent.
  await waitFor(() => expect(screen.getByLabelText("Message Genie")).toBeEnabled());
  const textarea = screen.getByLabelText("Message Genie");
  await user.clear(textarea);
  await user.type(textarea, `${text}{Enter}`);
  return user;
}

/** A scripted agent turn: real MCP-style tool events plus a streamed reply. */
function previewTurn(context, reply = 'Here is your preview. Use "Confirm & place order" if it looks right.') {
  const built = createMockGeniePreview(context);
  if (built.error) {
    return [
      ...agentToolEvents("view_cart", {}, { cart: { items: [] } }, "call_view"),
      ...agentToolEvents("preview_order", {}, { __error: `${built.error.code}: ${built.error.message}` }, "call_preview"),
      ...agentTextEvents(`I couldn't prepare a preview: ${built.error.message}`),
    ];
  }
  return [
    ...agentToolEvents("view_cart", {}, { cart: { items: [], totals: { total: 0 } } }, "call_view"),
    ...agentToolEvents("preview_order", {}, { preview: built.preview, nextStep: "Wait for explicit confirmation." }, "call_preview"),
    { type: "data-preview", data: { conversationId: context.conversationId, preview: built.preview } },
    ...agentTextEvents(reply),
  ];
}

describe("Genie page (food-ordering conversation)", () => {
  it("shows a sign-in gate when signed out", async () => {
    renderApp("/genie");
    expect(await screen.findByRole("heading", { name: "Sign in to talk to Genie" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Message Genie")).not.toBeInTheDocument();
    const gate = screen.getByRole("heading", { name: "Sign in to talk to Genie" }).closest("section");
    expect(within(gate).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
    expect(within(gate).getByRole("link", { name: "Create an account" })).toHaveAttribute("href", "/signup");
  });

  it("opens with customer-facing chrome, prompt chips, empty activity, live cart and profile", async () => {
    seedSession({ name: "Aarav Sharma", diet: "nonveg", allergens: ["peanut"], budget: 500 });
    renderApp("/genie");
    const log = await openGenie();

    expect(screen.getByRole("heading", { level: 1, name: "Genie" })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId("genie-status")).toHaveTextContent("Online · Ready to help"),
    );
    expect(within(log).getByText(/I'm Genie\. Tell me what you're craving/)).toBeInTheDocument();
    expect(screen.queryByText(/scripted demo/i)).not.toBeInTheDocument();
    // No developer-facing labels leak into the customer UI.
    expect(screen.queryByText(/MCP|Gemini|Live agent|AI model/i)).not.toBeInTheDocument();

    const group = suggestions();
    expect(within(group).getAllByRole("button")).toHaveLength(PROMPT_CHIPS.length);
    for (const chip of PROMPT_CHIPS) {
      expect(within(group).getByRole("button", { name: chip.prompt })).toBeInTheDocument();
    }

    expect(screen.getByLabelText("Message Genie")).toHaveValue("");
    expect(screen.getByLabelText("Message Genie")).toBeEnabled();
    expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();

    const act = activity();
    expect(within(act).getByText("Nothing in progress")).toBeInTheDocument();
    expect(within(act).getByText("Ready")).toBeInTheDocument();

    const cart = liveCart();
    await waitFor(() => expect(within(cart).getByText("0 items")).toBeInTheDocument());
    expect(within(cart).getByText("Your cart is empty")).toBeInTheDocument();

    const profile = screen.getByRole("region", { name: "Your preferences" });
    await waitFor(() => expect(within(profile).getByText("Aarav Sharma")).toBeInTheDocument());
    expect(within(profile).getByText("Non-vegetarian")).toBeInTheDocument();
    expect(within(profile).getByText("Peanut")).toBeInTheDocument();
    expect(within(profile).getByText("₹500")).toBeInTheDocument();
    expect(within(profile).getByRole("link", { name: "Edit your profile" })).toHaveAttribute("href", "/profile");
  });

  it("shows a clear setup banner and disables chat when the AI provider is not configured", async () => {
    setMockGenieStatus({ configured: false, provider: "google", model: "gemini-3.5-flash-lite" });
    seedSession({ name: "Aarav Sharma" });
    renderApp("/genie");
    await openGenie();

    expect((await screen.findAllByText("Genie is temporarily unavailable.")).length).toBeGreaterThan(0);
    // Internal provider and environment details stay out of the customer UI.
    expect(screen.queryByText(/AI_PROVIDER_API_KEY|API key|provider/i)).not.toBeInTheDocument();
    expect(screen.getByTestId("genie-status")).toHaveTextContent("Temporarily unavailable");
    expect(screen.getByLabelText("Message Genie")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();
    for (const chip of PROMPT_CHIPS) {
      expect(within(suggestions()).getByRole("button", { name: chip.prompt })).toBeDisabled();
    }
    expect(getMockState().genieChatRequests).toHaveLength(0);
  });

  it("streams a real turn with visible tool traces and refreshes the live cart from the API", async () => {
    const session = seedSession({ name: "Aarav Sharma", allergens: ["peanut"] });
    renderApp("/genie");
    const log = await openGenie();
    await waitFor(() => expect(within(liveCart()).getByText("Your cart is empty")).toBeInTheDocument());

    queueGenieTurn(async (context) => {
      const addRes = await mockFetch("/api/cart/items", {
        method: "POST",
        headers: { Authorization: `Bearer ${context.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ dishId: "D1472", quantity: 2 }),
      });
      const addPayload = await addRes.json();
      return [
        ...agentToolEvents(
          "search_restaurants",
          { q: "grill", city: "Pune" },
          { restaurants: [{ id: "R059", name: "Grill Cafe 59" }] },
          "call_search",
        ),
        ...agentToolEvents(
          "add_to_cart",
          { dishId: "D1472", quantity: 2 },
          addPayload,
          "call_add",
        ),
        ...agentTextEvents("Added 2 × Schezwan Fried Rice (Combo) from Grill Cafe 59 to your cart."),
      ];
    });

    await sendMessage("Add two Schezwan Fried Rice from Grill Cafe 59.");

    expect(
      await within(log).findByText("Added 2 × Schezwan Fried Rice (Combo) from Grill Cafe 59 to your cart."),
    ).toBeInTheDocument();

    const act = activity();
    expect(within(act).getByText("Search restaurants")).toBeInTheDocument();
    expect(within(act).getByText("Add to cart")).toBeInTheDocument();
    expect(within(act).getAllByText("Done")).toHaveLength(2);
    expect(within(act).getByText("1 restaurant found")).toBeInTheDocument();
    expect(within(act).getByText("2 items · ₹524")).toBeInTheDocument();
    expect(within(act).queryByText(/simulated/i)).not.toBeInTheDocument();

    await waitFor(() => {
      const cart = liveCart();
      expect(within(cart).getByText("2 items")).toBeInTheDocument();
      expect(within(cart).getByText("Grill Cafe 59")).toBeInTheDocument();
      expect(within(cart).getByText(/Schezwan Fried Rice \(Combo\)/)).toBeInTheDocument();
      expect(within(cart).getByText("₹524")).toBeInTheDocument();
    });
    await waitFor(async () => {
      const cart = await apiCart(session.token);
      expect(simpleItems(cart)).toEqual([{ dishId: "D1472", qty: 2 }]);
    });
    // The user's message went to the streaming endpoint with the auth token.
    const requests = getMockState().genieChatRequests;
    expect(requests).toHaveLength(1);
    expect(requests[0].messages.at(-1).parts[0].text).toBe(
      "Add two Schezwan Fried Rice from Grill Cafe 59.",
    );
  });

  it("keeps multi-turn context and sends the prior conversation back with the next message", async () => {
    seedSession({ name: "Aarav Sharma", allergens: ["peanut"] });
    renderApp("/genie");
    const log = await openGenie();

    queueGenieTurn(() => agentTextEvents("Acknowledge: I'll look for Chinese food in Pune."));
    queueGenieTurn(() => agentTextEvents("Acknowledge: shortlist sorted by rating."));

    await sendMessage("I want Chinese food in Pune.");
    expect(
      await within(log).findByText("Acknowledge: I'll look for Chinese food in Pune."),
    ).toBeInTheDocument();

    await sendMessage("Sort it by rating.");
    expect(await within(log).findByText("Acknowledge: shortlist sorted by rating.")).toBeInTheDocument();

    const requests = getMockState().genieChatRequests;
    expect(requests).toHaveLength(2);
    expect(requests[1].conversationId).toBe(requests[0].conversationId);
    const texts = requests[1].messages.flatMap((message) =>
      message.parts.filter((part) => part.type === "text").map((part) => part.text),
    );
    expect(texts).toEqual([
      "I want Chinese food in Pune.",
      "Acknowledge: I'll look for Chinese food in Pune.",
      "Sort it by rating.",
    ]);
    // No client-invented tool or preview parts are replayed to the backend.
    const serialised = JSON.stringify(requests[1].messages);
    expect(serialised).not.toContain("tool");
    expect(serialised).not.toContain("confirmationId");
  });

  it("previews via MCP, stops before placement and places only after explicit confirmation", async () => {
    const session = seedSession({ name: "Aarav Sharma" });
    seedCart(null, [{ dishId: "D1472", quantity: 2 }]);
    renderApp("/genie");
    const log = await openGenie();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Open cart, 2 items" })).toBeInTheDocument(),
    );

    queueGenieTurn((context) => previewTurn(context));
    const user = await sendMessage("Place the order.");
    await within(log).findByText(/Here is your preview\. Use "Confirm & place order"/);

    const card = await screen.findByTestId("genie-preview-card");
    expect(within(card).getByText("Grill Cafe 59")).toBeInTheDocument();
    expect(within(card).getByText("Total to pay")).toBeInTheDocument();
    expect(within(card).getAllByText("₹524").length).toBeGreaterThan(0);
    expect(within(card).getByText(/Preview only — nothing is placed yet/)).toBeInTheDocument();

    const act = activity();
    expect(within(act).getByText("Read cart")).toBeInTheDocument();
    expect(within(act).getByText("Preview order")).toBeInTheDocument();
    expect(within(act).getAllByText("Done")).toHaveLength(2);
    expect(within(act).getByText("₹524 preview ready")).toBeInTheDocument();

    // Nothing is placed until the user confirms.
    let orders = await apiJson("/orders", session.token);
    expect(orders.data).toEqual([]);
    expect(getMockState().genieConfirmRequests).toHaveLength(0);

    await user.click(within(card).getByRole("button", { name: "Confirm & place order" }));

    // The success overlay appears only after the backend confirms placement.
    const success = await screen.findByTestId("order-success-modal");
    expect(within(success).getByRole("heading", { name: "Order placed successfully!" })).toBeInTheDocument();
    expect(within(success).getByTestId("order-success-id")).toHaveTextContent("TG-TEST-0001");
    expect(within(success).getByText(/2 items · ₹524/)).toBeInTheDocument();

    const placed = await screen.findByTestId("genie-placed-card");
    expect(within(placed).getByText("TG-TEST-0001")).toBeInTheDocument();
    expect(within(placed).getByText(/Grill Cafe 59 · PLACED · ₹524/)).toBeInTheDocument();
    expect(within(placed).getByText(/Your order is confirmed\. No payment was charged\./)).toBeInTheDocument();
    expect(within(placed).getByRole("link", { name: /Track Order/ })).toHaveAttribute(
      "href",
      "/track?order=TG-TEST-0001",
    );
    expect(screen.queryByTestId("genie-preview-card")).not.toBeInTheDocument();
    expect(getMockState().genieConfirmRequests).toEqual([
      expect.objectContaining({ approvedOverLimit: false }),
    ]);

    await waitFor(async () => {
      orders = await apiJson("/orders", session.token);
      expect(orders.data).toHaveLength(1);
      expect(orders.data[0]).toMatchObject({ id: "TG-TEST-0001", status: "PLACED", total: 524 });
    });
    await waitFor(() =>
      expect(within(liveCart()).getByText("Your cart is empty")).toBeInTheDocument(),
    );

    // Track Order closes the overlay and opens the tracking page.
    await user.click(within(success).getByRole("button", { name: "Track Order" }));
    await waitFor(() => expect(currentLocation()).toBe("/track?order=TG-TEST-0001"));
  });

  it("requires renewed explicit approval above ₹2,000 before confirming", async () => {
    const session = seedSession({ name: "Aarav Sharma" });
    seedCart(null, [{ dishId: "D1472", quantity: 9 }]);
    renderApp("/genie");
    const log = await openGenie();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Open cart, 9 items" })).toBeInTheDocument(),
    );

    queueGenieTurn((context) =>
      previewTurn(
        context,
        "This preview comes to ₹2,183 — above ₹2,000, so it needs your explicit approval.",
      ),
    );
    const user = await sendMessage("Preview my order.");
    await within(log).findByText(/above ₹2,000, so it needs your explicit approval/);

    const card = await screen.findByTestId("genie-preview-card");
    expect(within(card).getAllByText("₹2,183").length).toBeGreaterThan(0);
    expect(within(card).getByText(/Above ₹2,000/)).toBeInTheDocument();
    const confirmButton = within(card).getByRole("button", { name: "Confirm & place order" });
    expect(confirmButton).toBeDisabled();

    // The backend also refuses the confirmation without over-limit approval.
    const conversationId = getMockState().genieChatRequests.at(-1).conversationId;
    const raw = await mockFetch("/api/genie/confirm", {
      method: "POST",
      headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ conversationId }),
    });
    expect(raw.status).toBe(422);
    expect((await raw.json()).error.code).toBe("APPROVAL_REQUIRED");

    const checkbox = within(card).getByRole("checkbox", {
      name: /I approve this total of ₹2,183/,
    });
    await user.click(checkbox);
    expect(confirmButton).toBeEnabled();
    await user.click(confirmButton);

    const success = await screen.findByTestId("order-success-modal");
    expect(within(success).getByRole("heading", { name: "Order placed successfully!" })).toBeInTheDocument();
    const placed = await screen.findByTestId("genie-placed-card");
    expect(within(placed).getByText(/₹2,183/)).toBeInTheDocument();
    expect(getMockState().genieConfirmRequests.at(-1)).toMatchObject({ approvedOverLimit: true });
    const orders = await apiJson("/orders", session.token);
    expect(orders.data).toHaveLength(1);
    expect(orders.data[0]).toMatchObject({ status: "PLACED", total: 2183 });
  });

  it("refuses confirmation after the cart changes and shows the backend message", async () => {
    const session = seedSession({ name: "Aarav Sharma" });
    seedCart(null, [{ dishId: "D1472", quantity: 2 }]);
    renderApp("/genie");
    const log = await openGenie();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Open cart, 2 items" })).toBeInTheDocument(),
    );

    // Default mock agent turn: view_cart + preview_order + data-preview.
    const user = await sendMessage("Preview my order.");
    await within(log).findByText(/Here's your preview from Grill Cafe 59 — ₹524/);
    const card = await screen.findByTestId("genie-preview-card");

    // Change the cart on the server after the preview was issued.
    await mockFetch("/api/cart/items", {
      method: "POST",
      headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ dishId: "D1471", quantity: 1 }),
    });

    await user.click(within(card).getByRole("button", { name: "Confirm & place order" }));

    expect(
      await screen.findByText(/Your cart changed after the preview\. Ask Genie to preview the order again\./),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId("genie-preview-card")).not.toBeInTheDocument());
    expect(screen.queryByTestId("genie-placed-card")).not.toBeInTheDocument();
    const orders = await apiJson("/orders", session.token);
    expect(orders.data).toEqual([]);
  });

  it("hides an invalidated preview when the agent reports a cart change", async () => {
    seedSession({ name: "Aarav Sharma" });
    seedCart(null, [{ dishId: "D1472", quantity: 2 }]);
    renderApp("/genie");
    const log = await openGenie();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Open cart, 2 items" })).toBeInTheDocument(),
    );

    await sendMessage("Preview my order.");
    await screen.findByTestId("genie-preview-card");

    queueGenieTurn((context) => [
      ...agentToolEvents("add_to_cart", { dishId: "D1471", quantity: 1 }, { cart: { items: [] } }, "call_add"),
      {
        type: "data-preview-invalidated",
        data: {
          conversationId: context.conversationId,
          reason: "cart_changed",
          message:
            "Your cart changed, so the previous order preview is no longer valid. Ask Genie to preview the order again.",
        },
      },
      ...agentTextEvents("Your cart changed, so I cleared the old preview."),
    ]);

    await sendMessage("Add one Veg Hakka Noodles.");
    expect(
      await within(log).findByText("Your cart changed, so I cleared the old preview."),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        /Your cart changed, so the previous order preview is no longer valid\. Ask Genie to preview the order again\./,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("genie-preview-card")).not.toBeInTheDocument();
  });

  it("surfaces stream error events and honest HTTP errors in the thread", async () => {
    seedSession({ name: "Aarav Sharma" });
    renderApp("/genie");
    const log = await openGenie();

    queueGenieTurn(() => [
      {
        type: "error",
        errorText:
          "The AI provider request failed (HTTP 429). Check the provider key, quota and model, then try again.",
      },
    ]);
    await sendMessage("Hello Genie.");

    expect(
      await within(log).findByText(/The AI provider request failed \(HTTP 429\)/),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);

    queueGenieTurn(() => ({
      __httpError: {
        status: 503,
        code: "MCP_UNAVAILABLE",
        message: "Genie's MCP tools are unavailable right now. Check that the MCP server is running and try again.",
      },
    }));
    await sendMessage("Try again.");

    // The failure is shown in the thread (as a failed reply) and as a composer alert.
    expect(within(log).getByText(/MCP tools are unavailable right now/)).toBeInTheDocument();
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
  });

  it("auto-sends a /genie?q=… prompt exactly once under StrictMode", async () => {
    seedSession({ name: "Aarav Sharma" });
    renderApp("/genie?q=I%20want%20chicken%20biryani.", { strict: true });
    await openGenie();

    const log = chatLog();
    expect(await within(log).findByText("I want chicken biryani.")).toBeInTheDocument();
    expect(
      await within(log).findByText(
        "I searched the catalogue. Ask me for a preview or tell me what you're craving.",
      ),
    ).toBeInTheDocument();
    expect(within(log).getAllByText("I want chicken biryani.")).toHaveLength(1);
    expect(getMockState().genieChatRequests).toHaveLength(1);
    await waitFor(() => expect(currentLocation()).toBe("/genie"));
    expect(screen.queryByTestId("genie-typing")).not.toBeInTheDocument();
  });

  it("resets the thread, tool activity, preview and conversation id with New chat", async () => {
    seedSession({ name: "Aarav Sharma" });
    renderApp("/genie");
    const log = await openGenie();

    queueGenieTurn(() => [
      ...agentToolEvents(
        "search_restaurants",
        { q: "dosa" },
        { restaurants: [{ id: "R001", name: "Chaat Hub 1" }] },
        "call_search",
      ),
      ...agentTextEvents("Here are some dosa options."),
    ]);
    await sendMessage("Find me a dosa.");
    expect(await within(log).findByText("Here are some dosa options.")).toBeInTheDocument();
    expect(within(activity()).getByText("Search restaurants")).toBeInTheDocument();
    const firstConversation = getMockState().genieChatRequests.at(-1).conversationId;

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "New chat" }));

    expect(within(log).queryByText("Find me a dosa.")).not.toBeInTheDocument();
    expect(within(log).queryByText("Here are some dosa options.")).not.toBeInTheDocument();
    expect(within(log).getByText(/I'm Genie\. Tell me what you're craving/)).toBeInTheDocument();
    expect(within(activity()).getByText("Nothing in progress")).toBeInTheDocument();
    expect(within(suggestions()).getAllByRole("button")).toHaveLength(PROMPT_CHIPS.length);
    expect(screen.getByLabelText("Message Genie")).toHaveValue("");

    queueGenieTurn(() => agentTextEvents("Fresh conversation reply."));
    await sendMessage("Hello again.");
    expect(await within(log).findByText("Fresh conversation reply.")).toBeInTheDocument();
    const secondConversation = getMockState().genieChatRequests.at(-1).conversationId;
    expect(secondConversation).not.toBe(firstConversation);
  });
});
