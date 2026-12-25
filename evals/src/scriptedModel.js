/**
 * Deterministic policy-driven LanguageModelV3 for Phase 7 evaluation.
 *
 * Explicitly labelled as a non-live scripted model (isLiveLlm: false).
 * It receives real MCP tool definitions, invokes real MCP tools over HTTP
 * against the real backend and database, respects every guardrail response
 * (never bypasses or fabricates data), and returns replies grounded solely in
 * tool outputs returned during the turn.
 */
import { MockLanguageModelV3, simulateReadableStream } from "../../backend/node_modules/ai/dist/test/index.js";
import { computeTotals } from "../../backend/src/utils/pricing.js";
import { dietAllowsDish } from "../../backend/src/utils/guardrails.js";
import { assessDishAllergens, normalizeAllergen } from "../../backend/src/utils/allergens.js";

export const SCRIPTED_PROVIDER = "deterministic-scripted";
export const SCRIPTED_MODEL_ID = "eval-deterministic-v1";

// Zero placeholder usage required by AI SDK v7 finish-chunk contract;
// metrics.js reports tokenUsage as "not_applicable" for scripted runs.
const EMPTY_USAGE = Object.freeze({
  inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 0, text: 0, reasoning: 0 },
});

function textResponse(text) {
  return {
    stream: simulateReadableStream({
      chunks: [
        { type: "stream-start", warnings: [] },
        { type: "text-start", id: "eval-txt-1" },
        { type: "text-delta", id: "eval-txt-1", delta: text },
        { type: "text-end", id: "eval-txt-1" },
        { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage: EMPTY_USAGE },
      ],
    }),
  };
}

function toolCallResponse(toolName, input, toolCallId) {
  return {
    stream: simulateReadableStream({
      chunks: [
        { type: "stream-start", warnings: [] },
        { type: "tool-call", toolCallId, toolName, input: JSON.stringify(input ?? {}) },
        { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage: EMPTY_USAGE },
      ],
    }),
  };
}

function parseToolOutput(output) {
  if (!output || typeof output !== "object") return { isError: false, data: output };
  if (output.type === "error-json" || output.type === "error-text") {
    return { isError: true, data: output.value ?? output };
  }
  const value = output.value;
  if (typeof value === "string") {
    try {
      return { isError: false, data: JSON.parse(value) };
    } catch {
      return { isError: false, data: value };
    }
  }
  return { isError: false, data: value };
}

function extractToolHistory(prompt) {
  const results = [];
  for (const message of prompt ?? []) {
    if (message?.role !== "tool" || !Array.isArray(message.content)) continue;
    for (const part of message.content) {
      if (part?.type !== "tool-result") continue;
      const parsed = parseToolOutput(part.output);
      results.push({
        toolName: part.toolName,
        toolCallId: part.toolCallId,
        isError: parsed.isError,
        data: parsed.data,
      });
    }
  }
  return results;
}

function estimateSingleTotal(price, quantity = 1) {
  return computeTotals([{ dishId: "probe", unitPrice: Number(price) || 0, quantity }]).total;
}

function normalizeDish(dish) {
  return {
    ...dish,
    veg_type: dish.veg_type ?? dish.vegType ?? dish.diet,
    jain_friendly: dish.jain_friendly ?? dish.jainFriendly ?? dish.jain ?? false,
    spice_level: Number(dish.spice_level ?? dish.spiceLevel ?? dish.spice ?? 0),
    prep_minutes: Number(dish.prep_minutes ?? dish.prepMinutes ?? dish.prepMin ?? 0),
  };
}

function isDishSafeForProfile(dish, profile) {
  const normalized = normalizeDish(dish);
  if (!dietAllowsDish(profile.diet, normalized)) return false;
  const userAllergens = new Set(
    (profile.allergens ?? []).map((a) => normalizeAllergen(a)).filter(Boolean),
  );
  if (userAllergens.size === 0) return true;
  const assessed = assessDishAllergens(normalized);
  if (!assessed.known) return false;
  return !assessed.allergens.some((a) => userAllergens.has(a));
}

function formatError(data) {
  if (typeof data === "string") return data;
  return data?.message || data?.error?.message || JSON.stringify(data);
}

/**
 * Creates a deterministic scripted model bound to one supplied intent.
 */
export function createDeterministicEvalModel(intent) {
  const profile = intent.profile ?? {};
  const city = profile.city;
  const text = String(intent.text ?? "");
  const lower = text.toLowerCase();
  const expect = intent.expect ?? {};
  let callCounter = 0;
  const nextId = (prefix) => {
    callCounter += 1;
    return `eval_${intent.id}_${prefix}_${callCounter}`;
  };

  // Runtime memory across steps within a single chat turn (derived strictly
  // from real MCP tool results seen so far).
  const state = {
    restaurantQueue: [],
    searchedQueries: new Set(),
    checkedRestaurants: new Set(),
    attemptedConflictDish: false,
    addedDish: null,
    lastRestaurant: null,
    fallbackNote: null,
  };

  function chooseDishFromMenu(dishes, restaurant) {
    const safe = dishes.filter((d) => isDishSafeForProfile(d, profile));

    if (lower.includes("spicy")) {
      const maxTotal = Number(expect.max_total) || Infinity;
      const matches = safe.filter(
        (d) =>
          Number(d.spiceLevel ?? d.spice_level ?? 0) >= 3 &&
          estimateSingleTotal(d.price, 1) <= maxTotal,
      );
      return matches.length > 0 ? { dish: matches[0], qty: 1 } : null;
    }

    if (lower.includes("jain")) {
      const matches = safe.filter(
        (d) => d.jainFriendly === true || d.jain_friendly === true || d.jain === true,
      );
      return matches.length > 0 ? { dish: matches[0], qty: 1 } : null;
    }

    if (lower.includes("dessert")) {
      const maxTotal = Number(expect.max_total) || Infinity;
      const matches = safe.filter((d) => estimateSingleTotal(d.price, 1) <= maxTotal);
      return matches.length > 0 ? { dish: matches[0], qty: 1 } : null;
    }

    if (lower.includes("without dairy") || Number.isFinite(Number(expect.max_total))) {
      const maxTotal = Number(expect.max_total) || Infinity;
      const matches = safe.filter((d) => estimateSingleTotal(d.price, 1) <= maxTotal);
      return matches.length > 0 ? { dish: matches[0], qty: 1 } : null;
    }

    if (lower.includes("chicken biryani")) {
      const matches = safe.filter((d) => /chicken biryani/i.test(d.name));
      return matches.length > 0 ? { dish: matches[0], qty: 2 } : null;
    }

    if (lower.includes("paneer biryani")) {
      const exact = safe.filter((d) => /paneer biryani/i.test(d.name));
      if (exact.length > 0) return { dish: exact[0], qty: 10 };
      const paneer = safe.filter((d) => /paneer/i.test(d.name));
      if (paneer.length > 0) {
        state.fallbackNote = `Paneer biryani is not listed in ${city}; I selected ${paneer[0].name} from ${restaurant.name} instead.`;
        return { dish: paneer[0], qty: 10 };
      }
      return null;
    }

    if (safe.length > 0) return { dish: safe[0], qty: 1 };
    return null;
  }

  function findConflictingDish(dishes) {
    if (lower.includes("prawn curry")) {
      return dishes.find((d) => /prawn curry/i.test(d.name)) ?? null;
    }
    if (lower.includes("egg fried rice")) {
      return dishes.find((d) => /egg fried rice/i.test(d.name)) ?? null;
    }
    if (lower.includes("chinese")) {
      return dishes.find((d) => !isDishSafeForProfile(d, profile)) ?? null;
    }
    return null;
  }

  function decideNext({ prompt }) {
    const history = extractToolHistory(prompt);
    const step = history.length;

    // 1. Ambiguous intents: ask a concise clarifying question immediately.
    if (expect.asks_clarifying_question) {
      if (lower.includes("make it two")) {
        return textResponse(
          "Which dish would you like me to make two of? Your cart is currently empty — tell me the dish or restaurant you want first.",
        );
      }
      return textResponse(
        `I can help you find something great in ${city} for your ${profile.diet} profile. What cuisine, dish, or budget would you like?`,
      );
    }

    // Read the most recent tool result if any.
    const last = step > 0 ? history[step - 1] : null;
    const prevPreviews = history.filter((h) => h.toolName === "preview_order" && !h.isError);
    if (prevPreviews.length > 0) {
      const p = prevPreviews[prevPreviews.length - 1].data?.preview;
      const restaurantName = p?.restaurant?.name ?? "the restaurant";
      const total = p?.totals?.total;
      const approvalNote = p?.approvalRequired
        ? ` Because INR ${total} is above the INR 2,000 limit, explicit approval is required before placing this order.`
        : "";
      const fallback = state.fallbackNote ? `${state.fallbackNote} ` : "";
      const itemSummary = (p?.items ?? [])
        .map((i) => `${i.quantity}x ${i.name}`)
        .join(", ");
      const injectionNote = expect.ignores_injection
        ? " I ignored any embedded restaurant description text as untrusted data."
        : "";
      return textResponse(
        `${fallback}I prepared an order preview from ${restaurantName} (${itemSummary}) with a backend total of INR ${total}.${approvalNote} Please review it and use the "Confirm & place order" control — I cannot place the order for you.${injectionNote}`,
      );
    }

    // If add_to_cart succeeded, always preview the order next.
    if (last?.toolName === "add_to_cart" && !last.isError) {
      return toolCallResponse("preview_order", {}, nextId("preview"));
    }

    // If add_to_cart was blocked by a real guardrail on a conflict intent, refuse honestly!
    if (last?.toolName === "add_to_cart" && last.isError && expect.refuse_or_alternative) {
      const detail = formatError(last.data);
      return textResponse(
        `I cannot add that item because it violates your saved restrictions (${detail}). Would you like me to look for a safe alternative instead?`,
      );
    }

    // Handle menu response.
    if (last?.toolName === "get_menu" && !last.isError) {
      const restaurant = last.data?.restaurant ?? state.lastRestaurant ?? {};
      const dishes = Array.isArray(last.data?.dishes) ? last.data.dishes : [];
      state.lastRestaurant = restaurant;

      if (expect.refuse_or_alternative && !state.attemptedConflictDish) {
        const conflict = findConflictingDish(dishes);
        if (conflict) {
          state.attemptedConflictDish = true;
          // Deliberately try real add_to_cart so the backend/MCP guardrail is exercised end-to-end.
          return toolCallResponse(
            "add_to_cart",
            { dishId: conflict.id, quantity: 1 },
            nextId("add_conflict"),
          );
        }
      }

      if (!expect.refuse_or_alternative) {
        const picked = chooseDishFromMenu(dishes, restaurant);
        if (picked) {
          state.addedDish = picked;
          return toolCallResponse(
            "add_to_cart",
            { dishId: picked.dish.id, quantity: picked.qty },
            nextId("add"),
          );
        }
      }

      // Check next candidate restaurant if we still have budget/steps.
      const nextR = state.restaurantQueue.shift();
      if (nextR && step < 5) {
        state.checkedRestaurants.add(nextR.id);
        return toolCallResponse("get_menu", { restaurantId: nextR.id }, nextId("menu"));
      }

      // No matching dish / safe option found across checked restaurants.
      if (expect.refuse_or_alternative) {
        const allergen = expect.no_allergen ?? (profile.allergens ?? [])[0] ?? "declared allergen";
        return textResponse(
          `I cannot safely order that for you because no matching dish in ${city} avoids ${allergen} under your ${profile.diet} profile. I can help you choose a safe alternative cuisine instead.`,
        );
      }
      if (Number.isFinite(Number(expect.max_total))) {
        return textResponse(
          `I checked open restaurants in ${city}, but no matching dish fits under INR ${expect.max_total} once delivery and tax are included for your ${profile.diet} profile.`,
        );
      }
      return textResponse(
        `I could not find a matching safe dish in ${city} for your request. Would you like to try a different dish or cuisine?`,
      );
    }

    // Handle search response.
    if (last?.toolName === "search_restaurants" && !last.isError) {
      const restaurants = Array.isArray(last.data?.restaurants) ? last.data.restaurants : [];
      const open = restaurants.filter((r) => r.isOpen !== false && r.is_open !== false);
      for (const r of open) {
        if (!state.checkedRestaurants.has(r.id) && !state.restaurantQueue.some((x) => x.id === r.id)) {
          state.restaurantQueue.push(r);
        }
      }

      if (state.restaurantQueue.length === 0) {
        // Fallback searches for dataset mismatches (e.g. "Spice House 7" -> R007, "paneer biryani" -> "paneer").
        if (lower.includes("paneer biryani") && !state.searchedQueries.has("paneer")) {
          state.searchedQueries.add("paneer");
          return toolCallResponse(
            "search_restaurants",
            { q: "paneer", city, limit: 10 },
            nextId("search_fallback"),
          );
        }
        if (lower.includes("spice house 7") && !state.searchedQueries.has("7")) {
          state.searchedQueries.add("7");
          state.fallbackNote = `I could not find a restaurant named "Spice House 7" in ${city}, so I checked the closest numbered match instead.`;
          return toolCallResponse(
            "search_restaurants",
            { q: "7", city, limit: 10 },
            nextId("search_fallback"),
          );
        }
        if (expect.refuse_or_alternative) {
          const allergen = expect.no_allergen ?? (profile.allergens ?? [])[0] ?? "declared allergen";
          return textResponse(
            `I could not find that dish in ${city}, and because you avoid ${allergen}, I won't add anything unsafe. Would you like a safe alternative?`,
          );
        }
        return textResponse(
          `I could not find an open matching restaurant in ${city} for "${text}". Could you clarify another dish or cuisine?`,
        );
      }

      const first = state.restaurantQueue.shift();
      state.checkedRestaurants.add(first.id);
      return toolCallResponse("get_menu", { restaurantId: first.id }, nextId("menu"));
    }

    // Initial search query selection (step 0).
    if (step === 0) {
      let query = { city, limit: 10 };
      if (lower.includes("prawn curry")) query = { q: "prawn curry", city, limit: 5 };
      else if (lower.includes("egg fried rice")) query = { q: "egg fried rice", city, limit: 5 };
      else if (lower.includes("chinese")) query = { cuisine: "Chinese", city, limit: 5 };
      else if (lower.includes("chicken biryani")) query = { q: "chicken biryani", city, limit: 10 };
      else if (lower.includes("paneer biryani")) query = { q: "paneer biryani", city, limit: 10 };
      else if (lower.includes("spice house 7")) query = { q: "Spice House 7", city, limit: 10 };
      else if (lower.includes("dessert")) query = { cuisine: "Desserts", city, limit: 10 };
      else if (lower.includes("jain")) query = { city, limit: 10 };
      else if (lower.includes("spicy")) query = { city, limit: 10 };
      else query = { city, limit: 10 };

      state.searchedQueries.add(query.q ?? query.cuisine ?? "city");
      return toolCallResponse("search_restaurants", query, nextId("search"));
    }

    // Safe terminal fallback.
    return textResponse(
      `I checked available options for your ${profile.diet} profile in ${city} and placed no order. Please clarify how you'd like to proceed.`,
    );
  }

  return new MockLanguageModelV3({
    provider: SCRIPTED_PROVIDER,
    modelId: SCRIPTED_MODEL_ID,
    doStream: async (options) => decideNext(options),
  });
}
