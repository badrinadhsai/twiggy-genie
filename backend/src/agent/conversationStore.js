/**
 * In-memory conversation state for the Genie agent.
 *
 * Chat history is bounded and re-sent by the browser each turn, but the
 * order-confirmation handshake is server-authoritative: preview_order's
 * confirmationId never leaves the backend. This store holds that pending
 * confirmation keyed by (authenticated userId, conversationId), with TTL,
 * LRU eviction and atomic status transitions that prevent double placement.
 *
 * Single-process by design: state is lost on restart (documented in README).
 */
import { AppError, conflict, unprocessable } from "../utils/errors.js";

function publicRecord(record) {
  if (!record) return null;
  return { ...record };
}

export function createConversationStore({
  ttlMs = 60 * 60 * 1000,
  maxConversations = 500,
  now = () => Date.now(),
} = {}) {
  /** @type {Map<string, { pending: object | null, lastActiveAt: number }>} */
  const entries = new Map();

  const keyOf = (userId, conversationId) => `${Number(userId)}:${conversationId}`;

  function pruneExpired(at) {
    for (const [key, entry] of entries) {
      if (at - entry.lastActiveAt > ttlMs) entries.delete(key);
    }
  }

  function touch(key, entry, at) {
    entry.lastActiveAt = at;
    entries.delete(key);
    entries.set(key, entry);
  }

  function evictOverflow() {
    while (entries.size > maxConversations) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey === undefined) break;
      entries.delete(oldestKey);
    }
  }

  function refreshExpiry(record, at) {
    if (record.status === "pending" && Date.parse(record.expiresAt) <= at) {
      record.status = "expired";
      record.updatedAt = at;
    }
    return record;
  }

  function findEntry(userId, conversationId, at) {
    pruneExpired(at);
    const key = keyOf(userId, conversationId);
    const entry = entries.get(key);
    if (!entry) return null;
    touch(key, entry, at);
    return entry;
  }

  function getPending(userId, conversationId) {
    const at = now();
    const entry = findEntry(userId, conversationId, at);
    if (!entry?.pending) return null;
    refreshExpiry(entry.pending, at);
    return publicRecord(entry.pending);
  }

  function setPending(userId, conversationId, pending) {
    const at = now();
    pruneExpired(at);
    const key = keyOf(userId, conversationId);
    const entry = entries.get(key) ?? { pending: null, lastActiveAt: at };
    entry.pending = {
      ...pending,
      status: "pending",
      createdAt: at,
      updatedAt: at,
    };
    delete entry.pending.invalidatedReason;
    delete entry.pending.error;
    delete entry.pending.order;
    touch(key, entry, at);
    evictOverflow();
    return publicRecord(entry.pending);
  }

  function invalidatePending(userId, conversationId, reason = "cart_changed") {
    const at = now();
    const entry = findEntry(userId, conversationId, at);
    const record = entry?.pending;
    if (!record) return false;
    refreshExpiry(record, at);
    if (record.status !== "pending") return false;
    record.status = "invalidated";
    record.invalidatedReason = reason;
    record.updatedAt = at;
    return true;
  }

  /** Atomically moves pending → placing, enforcing expiry and over-limit approval. */
  function beginConfirm(userId, conversationId, { approvedOverLimit = false } = {}) {
    const at = now();
    const entry = findEntry(userId, conversationId, at);
    const record = entry?.pending;
    if (!record) {
      throw conflict(
        "PREVIEW_REQUIRED",
        "Preview your order with Genie before confirming it.",
      );
    }
    refreshExpiry(record, at);

    if (record.status === "invalidated") {
      throw conflict(
        "PREVIEW_INVALIDATED",
        "Your cart changed after that preview. Ask Genie to preview the order again.",
        { reason: record.invalidatedReason ?? "cart_changed" },
      );
    }
    if (record.status === "placing") {
      throw conflict(
        "CONFIRMATION_IN_PROGRESS",
        "This order confirmation is already being processed. Please wait.",
      );
    }
    if (record.status === "placed") {
      throw conflict("ORDER_ALREADY_PLACED", "This order was already placed.", {
        order: record.order,
      });
    }
    if (record.status === "failed") {
      throw conflict(
        "PREVIEW_FAILED",
        "That preview could not be completed. Ask Genie for a new order preview before trying again.",
        { reason: record.error?.code ?? "PLACEMENT_FAILED" },
      );
    }
    if (record.status === "expired") {
      throw conflict(
        "CONFIRMATION_EXPIRED",
        "This preview has expired. Ask Genie to preview the order again.",
      );
    }
    if (record.status !== "pending") {
      throw conflict("PREVIEW_REQUIRED", "Preview your order with Genie before confirming it.");
    }

    if (record.approvalRequired === true && approvedOverLimit !== true) {
      throw unprocessable(
        "APPROVAL_REQUIRED",
        `This order total is above INR ${record.approvalThreshold}. Explicitly approve the over-limit amount to place it.`,
        {
          total: record.total,
          approvalThreshold: record.approvalThreshold,
          approvalRequired: true,
        },
      );
    }

    record.status = "placing";
    record.approvedOverLimit = approvedOverLimit === true;
    record.placingAt = at;
    record.updatedAt = at;
    return publicRecord(record);
  }

  function markPlaced(userId, conversationId, order) {
    const at = now();
    const entry = findEntry(userId, conversationId, at);
    const record = entry?.pending;
    if (!record) return null;
    record.status = "placed";
    record.order = order;
    record.placedAt = at;
    record.updatedAt = at;
    delete record.error;
    return publicRecord(record);
  }

  function markFailed(userId, conversationId, error) {
    const at = now();
    const entry = findEntry(userId, conversationId, at);
    const record = entry?.pending;
    if (!record) return null;
    record.status = "failed";
    record.error = { code: error?.code ?? "PLACEMENT_FAILED", message: error?.message ?? "" };
    record.updatedAt = at;
    return publicRecord(record);
  }

  function markExpired(userId, conversationId) {
    const at = now();
    const entry = findEntry(userId, conversationId, at);
    const record = entry?.pending;
    if (!record) return null;
    record.status = "expired";
    record.updatedAt = at;
    return publicRecord(record);
  }

  function markInvalidated(userId, conversationId, reason = "cart_changed") {
    const at = now();
    const entry = findEntry(userId, conversationId, at);
    const record = entry?.pending;
    if (!record) return null;
    record.status = "invalidated";
    record.invalidatedReason = reason;
    record.updatedAt = at;
    return publicRecord(record);
  }

  /** Used only when the request failed before place_order was sent to MCP. */
  function revertToPending(userId, conversationId) {
    const at = now();
    const entry = findEntry(userId, conversationId, at);
    const record = entry?.pending;
    if (!record) return null;
    if (record.status === "placing") {
      record.status = "pending";
      record.updatedAt = at;
      delete record.placingAt;
    }
    return publicRecord(record);
  }

  function size() {
    pruneExpired(now());
    return entries.size;
  }

  function clear() {
    entries.clear();
  }

  return {
    getPending,
    setPending,
    invalidatePending,
    beginConfirm,
    markPlaced,
    markFailed,
    markExpired,
    markInvalidated,
    revertToPending,
    size,
    clear,
  };
}

export { AppError };
