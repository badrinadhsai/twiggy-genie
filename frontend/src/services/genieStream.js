/**
 * Pure helpers for the Genie agent conversation UI.
 *
 * The backend streams the AI SDK UI message protocol over SSE. These helpers
 * fold those events into plain chat messages with typed parts:
 *   - { type: "text", id, text }
 *   - { type: "tool", toolCallId, toolName, input, state, output, errorText }
 *   - { type: "data", dataType: "preview" | "preview-invalidated", data }
 *   - { type: "error", errorText }
 * Nothing here talks to the network; the hook and tests drive it directly.
 */

let idCounter = 0;

export function newMessageId(prefix = "m") {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
}

/** Conversation ids must match the backend rule: letters, digits, - or _. */
export function newConversationId() {
  const random =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `conv-${random}`.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
}

export function createUserMessage(text) {
  return { id: newMessageId("u"), role: "user", parts: [{ type: "text", text }] };
}

export function createAssistantMessage() {
  return { id: newMessageId("a"), role: "assistant", parts: [] };
}

export function createWelcomeMessage(profile) {
  const firstName = String(profile?.name ?? "").trim().split(/\s+/)[0];
  const hello = firstName && firstName !== "Guest" ? `Hi ${firstName}` : "Hi";
  return {
    id: newMessageId("w"),
    role: "assistant",
    // Shown locally only; never sent back to the model as conversation history.
    localOnly: true,
    parts: [
      {
        type: "text",
        text: `${hello} — I'm Genie. Tell me what you're craving, your budget or a cuisine, and I'll search the live restaurants and menus with MCP tools. I can build your cart, prepare an order preview, track an order or cancel one. Nothing is ordered until you confirm the preview yourself.`,
      },
    ],
  };
}

export function messageText(message) {
  return (message?.parts ?? [])
    .filter((part) => part?.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("");
}

/**
 * Applies one UI-message stream event to the assistant message with the given
 * id. Returns a new messages array; unknown lifecycle events are ignored.
 */
export function applyAgentEvent(messages, assistantId, event) {
  const type = event?.type;
  if (!type) return messages;

  return messages.map((message) => {
    if (message.id !== assistantId) return message;
    const parts = [...(message.parts ?? [])];

    const upsertTool = (toolCallId, patch) => {
      const index = parts.findIndex((part) => part.type === "tool" && part.toolCallId === toolCallId);
      if (index === -1) {
        parts.push({
          type: "tool",
          toolCallId,
          toolName: patch.toolName ?? "tool",
          state: "input-streaming",
          ...patch,
        });
      } else {
        parts[index] = { ...parts[index], ...patch };
      }
    };

    const upsertText = (textId, update) => {
      const index = parts.findIndex((part) => part.type === "text" && part.id === textId);
      if (index === -1) {
        parts.push({ type: "text", id: textId, text: update("") });
      } else {
        parts[index] = { ...parts[index], text: update(parts[index].text ?? "") };
      }
    };

    switch (type) {
      case "text-start":
        upsertText(event.id ?? "text", (current) => current);
        break;
      case "text-delta":
        upsertText(event.id ?? "text", (current) => current + String(event.delta ?? event.textDelta ?? ""));
        break;
      case "tool-input-start":
        upsertTool(event.toolCallId ?? newMessageId("call"), {
          toolName: event.toolName ?? "tool",
          state: "input-streaming",
        });
        break;
      case "tool-input-available":
        upsertTool(event.toolCallId ?? newMessageId("call"), {
          toolName: event.toolName ?? "tool",
          input: event.input ?? {},
          state: "input-available",
        });
        break;
      case "tool-input-error":
        upsertTool(event.toolCallId ?? newMessageId("call"), {
          toolName: event.toolName ?? "tool",
          state: "output-error",
          errorText: String(event.errorText ?? "Invalid tool input."),
        });
        break;
      case "tool-output-available":
        upsertTool(event.toolCallId ?? newMessageId("call"), {
          state: "output-available",
          output: event.output,
        });
        break;
      case "tool-output-error":
        upsertTool(event.toolCallId ?? newMessageId("call"), {
          state: "output-error",
          errorText: String(event.errorText ?? "The tool call failed."),
        });
        break;
      case "data-preview":
        parts.push({ type: "data", dataType: "preview", data: event.data ?? null });
        break;
      case "data-preview-invalidated":
        parts.push({ type: "data", dataType: "preview-invalidated", data: event.data ?? null });
        break;
      case "error":
        parts.push({
          type: "error",
          errorText: String(event.errorText ?? event.error ?? "Genie hit an error. Please try again."),
        });
        break;
      default:
        // start, finish, step markers, reasoning/source and other data events
        return message;
    }
    return { ...message, parts };
  });
}

/**
 * Builds the request history for the backend. Only plain user/assistant text
 * is sent: tool outputs, previews and any client-invented parts are dropped so
 * the server re-derives commerce state through MCP.
 */
export function historyFromMessages(messages, maxMessages = 20) {
  const history = [];
  for (const message of messages ?? []) {
    if (message?.localOnly) continue;
    if (message?.role !== "user" && message?.role !== "assistant") continue;
    const text = messageText(message).trim();
    if (!text) continue;
    history.push({
      id: message.id,
      role: message.role,
      parts: [{ type: "text", text: text.slice(0, 4000) }],
    });
  }
  return history.slice(-maxMessages);
}

/** Tool parts of the most recent assistant message (the visible live trace). */
export function collectToolParts(messages) {
  const list = messages ?? [];
  for (let index = list.length - 1; index >= 0; index -= 1) {
    const message = list[index];
    if (message?.role !== "assistant") continue;
    return (message.parts ?? []).filter((part) => part?.type === "tool");
  }
  return [];
}

export const TOOL_LABELS = Object.freeze({
  search_restaurants: "Search restaurants",
  get_menu: "Read menu",
  add_to_cart: "Add to cart",
  view_cart: "Read cart",
  preview_order: "Preview order",
  track_order: "Track order",
  cancel_order: "Cancel order",
});

export function toolLabel(name) {
  return TOOL_LABELS[name] ?? String(name ?? "tool");
}

function formatRupees(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  return `₹${number.toLocaleString("en-IN")}`;
}

export function summarizeToolInput(input) {
  if (!input || typeof input !== "object") return "";
  const entries = Object.entries(input).filter(
    ([, value]) => value !== undefined && value !== null && value !== "",
  );
  if (entries.length === 0) return "";
  return entries
    .map(([key, value]) => {
      const text = typeof value === "object" ? JSON.stringify(value) : String(value);
      return `${key}: ${text.length > 60 ? `${text.slice(0, 57)}…` : text}`;
    })
    .join(" · ");
}

export function summarizeToolOutput(name, output) {
  if (!output || typeof output !== "object") return "";
  switch (name) {
    case "search_restaurants": {
      const count = Array.isArray(output.restaurants) ? output.restaurants.length : null;
      return count === null ? "" : `${count} ${count === 1 ? "restaurant" : "restaurants"} found`;
    }
    case "get_menu": {
      const dishes = Array.isArray(output.dishes) ? output.dishes.length : null;
      return [output.restaurant?.name, dishes === null ? null : `${dishes} dishes`]
        .filter(Boolean)
        .join(" · ");
    }
    case "add_to_cart":
    case "view_cart": {
      const cart = output.cart;
      if (!cart) return "";
      const count = cart.totals?.itemCount ?? cart.items?.length ?? 0;
      const total = formatRupees(cart.totals?.total);
      return `${count} ${count === 1 ? "item" : "items"}${total ? ` · ${total}` : ""}`;
    }
    case "preview_order": {
      const preview = output.preview ?? output;
      const total = formatRupees(preview?.totals?.total);
      if (!total) return "";
      return preview?.approvalRequired
        ? `${total} preview · approval needed above ₹2,000`
        : `${total} preview ready`;
    }
    case "track_order":
      return [output.order?.id, output.order?.status].filter(Boolean).join(" · ");
    case "cancel_order":
      return [output.order?.id, output.order?.status ?? "CANCELLED"].filter(Boolean).join(" · ");
    default:
      return typeof output.notice === "string" ? output.notice : "";
  }
}
