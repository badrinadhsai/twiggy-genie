import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api, streamGenieChat } from "../services/api";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { PROMPT_CHIPS } from "../data/geniePrompts";
import {
  applyAgentEvent,
  collectToolParts,
  createAssistantMessage,
  createUserMessage,
  createWelcomeMessage,
  historyFromMessages,
  newConversationId,
} from "../services/genieStream";

/**
 * Drives the AI Genie agent for the /genie page.
 *
 * - Chat turns stream from POST /api/genie/chat (AI provider + live MCP tools).
 * - The preview confirmation id never reaches the browser: the hook only holds
 *   the redacted preview and asks POST /api/genie/confirm to place the order
 *   after the user explicitly confirms (and approves over ₹2,000 totals).
 * - Multi-turn history is re-sent each turn and stored in sessionStorage per
 *   signed-in user so a refresh keeps the thread.
 * - The live cart is refreshed from the API after turns that touch the cart.
 */

const STORAGE_PREFIX = "twiggy-genie-agent-chat-v2";
const CART_TOOLS = new Set([
  "add_to_cart",
  "view_cart",
  "preview_order",
  "track_order",
  "cancel_order",
]);
// Confirmation failures after which the stored preview is no longer usable.
const PREVIEW_DEAD_CODES = new Set([
  "PREVIEW_INVALIDATED",
  "CONFIRMATION_EXPIRED",
  "PREVIEW_REQUIRED",
  "PREVIEW_FAILED",
  "CONFIRMATION_USED",
  "CONFIRMATION_INVALID",
]);

const EMPTY_STATUS = { status: "loading", configured: false, provider: null, model: null };

function storageKey(userId) {
  return `${STORAGE_PREFIX}:${userId ?? "guest"}`;
}

function freshConversation(profile) {
  return {
    conversationId: newConversationId(),
    messages: [createWelcomeMessage(profile)],
    preview: null,
    placement: null,
  };
}

function isValidStoredMessage(message) {
  return (
    message &&
    (message.role === "user" || message.role === "assistant") &&
    Array.isArray(message.parts)
  );
}

function loadConversation(profile, userId) {
  const fresh = () => freshConversation(profile);
  try {
    const raw = sessionStorage.getItem(storageKey(userId));
    if (!raw) return fresh();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return fresh();
    if (
      typeof parsed.conversationId !== "string" ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(parsed.conversationId)
    ) {
      return fresh();
    }
    if (!Array.isArray(parsed.messages) || parsed.messages.length === 0) return fresh();
    if (!parsed.messages.every(isValidStoredMessage)) return fresh();
    return {
      conversationId: parsed.conversationId,
      messages: parsed.messages,
      preview: parsed.preview && typeof parsed.preview === "object" ? parsed.preview : null,
      placement: parsed.placement?.order?.id ? parsed.placement : null,
    };
  } catch {
    return fresh();
  }
}

export function useGenie() {
  const { profile, user, isSignedIn, isAuthLoading } = useAuth();
  const { refreshCart } = useCart();
  const userId = user?.id ?? null;

  const [initial] = useState(() => loadConversation(profile, userId));
  const [conversationId, setConversationId] = useState(initial.conversationId);
  const [messages, setMessages] = useState(initial.messages);
  const [preview, setPreview] = useState(initial.preview);
  const [placement, setPlacement] = useState(initial.placement);
  const [status, setStatus] = useState("ready");
  const [streamError, setStreamError] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState(null);
  const [successOrder, setSuccessOrder] = useState(null);
  const [agentStatus, setAgentStatus] = useState(EMPTY_STATUS);

  const conversationIdRef = useRef(conversationId);
  const messagesRef = useRef(messages);
  const previewRef = useRef(preview);
  const profileRef = useRef(profile);
  const userIdRef = useRef(userId);
  const busyRef = useRef(false);
  const confirmingRef = useRef(false);
  const abortRef = useRef(null);
  const previousUserRef = useRef(userId);
  const agentReadyRef = useRef(false);

  conversationIdRef.current = conversationId;
  previewRef.current = preview;
  profileRef.current = profile;
  userIdRef.current = userId;
  agentReadyRef.current = agentStatus.status === "ready" && agentStatus.configured;

  // Non-secret provider status from GET /api/genie/status.
  useEffect(() => {
    let cancelled = false;
    api
      .genieStatus()
      .then((res) => {
        if (cancelled) return;
        setAgentStatus({
          status: "ready",
          configured: res?.configured === true,
          provider: res?.provider ?? null,
          model: res?.model ?? null,
        });
      })
      .catch(() => {
        if (!cancelled) setAgentStatus({ status: "error", configured: false, provider: null, model: null });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // The conversation belongs to one signed-in account: reset when it changes.
  useEffect(() => {
    if (previousUserRef.current === userId) return;
    previousUserRef.current = userId;
    abortRef.current?.abort();
    abortRef.current = null;
    busyRef.current = false;
    confirmingRef.current = false;
    const next = loadConversation(profile, userId);
    conversationIdRef.current = next.conversationId;
    messagesRef.current = next.messages;
    previewRef.current = next.preview;
    setConversationId(next.conversationId);
    setMessages(next.messages);
    setPreview(next.preview);
    setPlacement(next.placement);
    setStatus("ready");
    setStreamError(null);
    setConfirmError(null);
    setConfirming(false);
    setSuccessOrder(null);
  }, [userId, profile]);

  // Persist the thread per user for the browser session.
  useEffect(() => {
    if (isAuthLoading || !isSignedIn) return;
    try {
      sessionStorage.setItem(
        storageKey(userId),
        JSON.stringify({ conversationId, messages, preview, placement }),
      );
    } catch {
      /* storage may be unavailable; the chat still works in memory */
    }
  }, [conversationId, messages, preview, placement, isSignedIn, isAuthLoading, userId]);

  const updateMessages = useCallback((updater) => {
    setMessages((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      messagesRef.current = next;
      return next;
    });
  }, []);

  const send = useCallback(
    async (rawText) => {
      const text = String(rawText ?? "").trim();
      if (!text || busyRef.current) return false;
      if (!isSignedIn) {
        setStreamError({ code: "UNAUTHORIZED", message: "Sign in to talk to Genie." });
        return false;
      }
      if (!agentReadyRef.current) {
        setStreamError({
          code: "AI_NOT_CONFIGURED",
          message: "Genie is temporarily unavailable right now. Please try again in a moment.",
        });
        return false;
      }

      busyRef.current = true;
      setStreamError(null);
      setConfirmError(null);
      setStatus("submitted");

      const userMessage = createUserMessage(text);
      const assistantMessage = createAssistantMessage();
      const history = historyFromMessages([...messagesRef.current, userMessage]);
      updateMessages([...messagesRef.current, userMessage, assistantMessage]);

      const controller = new AbortController();
      abortRef.current = controller;
      let cartTouched = false;

      try {
        await streamGenieChat({
          conversationId: conversationIdRef.current,
          messages: history,
          signal: controller.signal,
          onEvent: (event) => {
            if (!event || typeof event !== "object") return;
            if (event.type === "data-preview") {
              setPreview(event.data?.preview ?? null);
              setPlacement(null);
              setConfirmError(null);
            } else if (event.type === "data-preview-invalidated") {
              setPreview(null);
            } else if (event.type === "error") {
              setStreamError({
                code: "STREAM_ERROR",
                message: String(event.errorText ?? "Genie hit an error. Please try again."),
              });
            }
            if (
              (event.type === "tool-input-available" || event.type === "tool-output-available") &&
              CART_TOOLS.has(event.toolName)
            ) {
              cartTouched = true;
            }
            setStatus("streaming");
            updateMessages((prev) => applyAgentEvent(prev, assistantMessage.id, event));
          },
        });
      } catch (error) {
        if (error?.name === "AbortError") {
          // Cancelled by New chat or unmount: no error to show.
        } else {
          const message = error?.message || "Genie could not reply. Please try again.";
          setStreamError({ code: error?.code ?? "CHAT_FAILED", message });
          updateMessages((prev) =>
            applyAgentEvent(prev, assistantMessage.id, { type: "error", errorText: message }),
          );
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        busyRef.current = false;
        setStatus("ready");
        // Drop an empty placeholder if the request failed before any event.
        updateMessages((prev) =>
          prev.filter(
            (message) =>
              !(message.id === assistantMessage.id && (message.parts ?? []).length === 0),
          ),
        );
        if (cartTouched) {
          try {
            await refreshCart();
          } catch {
            /* cartError is shown by the cart context */
          }
        }
      }
      return true;
    },
    [isSignedIn, refreshCart, updateMessages],
  );

  const confirm = useCallback(
    async ({ approvedOverLimit = false } = {}) => {
      if (confirmingRef.current || !isSignedIn) return false;
      if (!previewRef.current) {
        setConfirmError({
          code: "PREVIEW_REQUIRED",
          message: "Preview your order with Genie before confirming it.",
        });
        return false;
      }
      confirmingRef.current = true;
      setConfirming(true);
      setConfirmError(null);
      try {
        const res = await api.genieConfirm({
          conversationId: conversationIdRef.current,
          approvedOverLimit: approvedOverLimit === true,
        });
        const order = res?.order;
        if (!order?.id) {
          throw new ApiError(
            502,
            "PLACEMENT_FAILED",
            "The order response was incomplete. Check Track orders before trying again.",
          );
        }
        setPlacement({
          order,
          notice: "Your order is confirmed. No payment was charged.",
        });
        setSuccessOrder(order);
        setPreview(null);
        previewRef.current = null;
        try {
          await refreshCart();
        } catch {
          /* cartError is shown by the cart context */
        }
        return true;
      } catch (error) {
        const code = error?.code ?? "PLACEMENT_FAILED";
        if (code === "ORDER_ALREADY_PLACED" && error?.details?.order?.id) {
          setPlacement({ order: error.details.order, notice: "This order was already placed." });
          setPreview(null);
          previewRef.current = null;
          return true;
        }
        setConfirmError({
          code,
          message: error?.message ?? "The order could not be placed.",
          details: error?.details,
        });
        if (PREVIEW_DEAD_CODES.has(code)) {
          setPreview(null);
          previewRef.current = null;
        }
        return false;
      } finally {
        confirmingRef.current = false;
        setConfirming(false);
      }
    },
    [isSignedIn, refreshCart],
  );

  const newChat = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    busyRef.current = false;
    confirmingRef.current = false;
    const fresh = freshConversation(profileRef.current);
    conversationIdRef.current = fresh.conversationId;
    messagesRef.current = fresh.messages;
    previewRef.current = null;
    setConversationId(fresh.conversationId);
    setMessages(fresh.messages);
    setPreview(null);
    setPlacement(null);
    setStreamError(null);
    setConfirmError(null);
    setConfirming(false);
    setSuccessOrder(null);
    setStatus("ready");
    try {
      sessionStorage.removeItem(storageKey(userIdRef.current));
    } catch {
      /* ignore */
    }
  }, []);

  const toolParts = useMemo(() => collectToolParts(messages), [messages]);
  const suggestions = useMemo(() => PROMPT_CHIPS.map((chip) => chip.prompt), []);
  const isThinking = status === "submitted" || status === "streaming";

  const dismissSuccess = useCallback(() => setSuccessOrder(null), []);

  return {
    conversationId,
    messages,
    status,
    isThinking,
    toolParts,
    preview,
    placement,
    successOrder,
    dismissSuccess,
    confirming,
    confirmError,
    streamError,
    agentStatus,
    suggestions,
    send,
    confirm,
    newChat,
  };
}
