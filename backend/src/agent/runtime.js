/**
 * Genie agent runtime: ties the provider model, live MCP session, bounded
 * conversation history, server-held order confirmation and streaming UI
 * protocol together.
 *
 * All commerce reads/writes go through the authenticated MCP tools. The LLM
 * never receives place_order, and the browser never receives a
 * confirmationId: the confirm route enforces the user's explicit confirmation
 * server-side and calls MCP place_order only after fresh cart verification.
 */
import { createUIMessageStream, stepCountIs, streamText } from "ai";
import { AppError, conflict } from "../utils/errors.js";
import { createAgentModel, resolveProviderConfig } from "./provider.js";
import { McpToolError, openMcpSession } from "./mcp.js";
import { buildAgentTools, ToolExecutionError } from "./tools.js";
import { createConversationStore } from "./conversationStore.js";
import { buildSystemPrompt, sanitizeChatHistory } from "./prompt.js";

const CONVERSATION_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const DEFAULT_AI_MAX_STEPS = 8;
const AI_MAX_STEPS_LIMIT = 12;
const FINAL_STEP_GUIDANCE =
  "FINAL RESPONSE STEP — TOOLS ARE DISABLED FOR THIS STEP. You have reached the configured step limit and no more tool calls are allowed. Do not call any tool. Using only the tool results already in this conversation, the server-provided profile and the user's messages, write a concise, useful reply now: summarise what you found or changed, explain any remaining uncertainty or useful next step honestly, and never invent data or claim an action that did not happen. If an order preview is pending, remind the user to review it and use the visible \"Confirm & place order\" control.";
const EMPTY_FINAL_STEP_TEXT =
  "I could not finish that reply. The tool results above are real — please ask me to continue, or start a new chat.";

export function normalizeConversationId(value, { required = false } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) {
      throw new AppError(400, "VALIDATION_ERROR", "conversationId is required.");
    }
    return "default";
  }
  if (typeof value !== "string" || !CONVERSATION_ID_PATTERN.test(value)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "conversationId must be 1-64 characters using letters, digits, hyphens or underscores.",
    );
  }
  return value;
}

export function extractCartSignature(payload) {
  const cart = payload?.cart ?? payload;
  return typeof cart?.cartSignature === "string" ? cart.cartSignature : null;
}

/** Safe, user-facing error messages for stream / tool errors (no secrets). */
export function streamErrorMessage(error) {
  if (error instanceof ToolExecutionError || error?.name === "ToolExecutionError") {
    return error.message || "The commerce tool could not complete the request.";
  }
  const name = String(error?.name ?? "");
  if (name === "AbortError" || name === "AI_AbortError" || error?.code === "ABORT_ERR") {
    return "Genie stopped this reply. Please try again.";
  }
  if (name.includes("NoSuchTool") || name.includes("InvalidToolInput")) {
    return "Genie tried to use a tool that isn't available or sent invalid input. I can only use the approved MCP tools.";
  }
  if (name.includes("ToolChoiceViolation")) {
    return "Genie tried to call a tool after reaching its step limit. Please ask it to continue or start a new chat.";
  }
  if (name.includes("APICallError")) {
    const status = error?.statusCode;
    return status
      ? `The AI provider request failed (HTTP ${status}). Check the provider key, quota and model, then try again.`
      : "The AI provider request failed. Check the provider configuration and try again.";
  }
  if (name.includes("LoadAPIKey") || name.includes("LoadSetting")) {
    return "Genie's AI provider is not configured correctly. Check the backend AI settings.";
  }
  if (name.includes("Timeout") || /timed? ?out/i.test(String(error?.message ?? ""))) {
    return "The AI provider took too long to respond. Please try again.";
  }
  return "Genie hit an error while replying. Please try again.";
}

function resolveMaxSteps(value) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return DEFAULT_AI_MAX_STEPS;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_AI_MAX_STEPS;
  return Math.min(AI_MAX_STEPS_LIMIT, Math.max(1, Math.floor(parsed)));
}

function withDeadline(promise, ms, timeoutError) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(timeoutError()), ms);
    timer.unref?.();
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function createAgentRuntime(options = {}) {
  const config = options.config ?? {};
  const now = typeof options.now === "function" ? options.now : () => Date.now();
  const store =
    options.store ??
    createConversationStore({
      ttlMs: config.agentConversationTtlMs ?? 60 * 60 * 1000,
      maxConversations: config.agentMaxConversations ?? 500,
      now,
    });

  let modelResolved = false;
  let cachedModel = null;

  function resolveModel() {
    if (!modelResolved) {
      modelResolved = true;
      if (Object.prototype.hasOwnProperty.call(options, "model")) {
        cachedModel = options.model ?? null;
      } else if (typeof options.createModel === "function") {
        cachedModel = options.createModel(config) ?? null;
      } else {
        cachedModel = createAgentModel(config).model;
      }
    }
    return cachedModel;
  }

  /** Non-secret provider status; never claims configured without a model. */
  function status() {
    const info = resolveProviderConfig(config);
    const model = resolveModel();
    return {
      configured: Boolean(model),
      provider: info.provider,
      model: info.model,
    };
  }

  function requireModel() {
    const model = resolveModel();
    if (!model) {
      throw new AppError(
        503,
        "AI_NOT_CONFIGURED",
        "Genie's AI provider is not configured. Set AI_PROVIDER_API_KEY (and AI_PROVIDER / AI_MODEL_ID / AI_PROVIDER_BASE_URL as needed) in backend/.env and restart the backend.",
      );
    }
    return model;
  }

  function openSession(token) {
    return openMcpSession({
      url: config.mcpUrl ?? "http://127.0.0.1:5001/mcp",
      token,
      timeoutMs: config.mcpTimeoutMs ?? 8000,
      createMcpClient: options.createMcpClient,
    });
  }

  /**
   * Validates the request, ensures the AI provider is configured and opens a
   * verified MCP session, then returns a UI message stream (SSE chunks).
   * Stream/tool errors are surfaced in-stream; the MCP session is closed when
   * the stream finishes, fails or is cancelled.
   */
  async function chat({ userId, profile, token, conversationId, messages, abortSignal }) {
    const conversation = normalizeConversationId(conversationId);
    const modelMessages = sanitizeChatHistory(messages, config);
    const model = requireModel();

    // Verify MCP + all eight tools before the stream starts so availability
    // problems return an honest HTTP error instead of a broken stream.
    const session = await openSession(token);

    try {
      const pending = store.getPending(userId, conversation);
      const system = buildSystemPrompt({
        profile,
        pending,
        now: new Date(now()),
      });

      return createUIMessageStream({
        execute: async ({ writer }) => {
          try {
            const tools = buildAgentTools({
              session,
              writer,
              store,
              userId,
              conversationId: conversation,
              now,
            });

            // Reserve the final allowed generation for a tool-free answer and
            // cap repeated tool calls with the same step budget. Without this,
            // a model that calls a tool on the last allowed step stops at
            // stepCountIs before it can summarise anything for the user.
            // Earlier steps keep the full tool schemas and guardrails. On the
            // reserved step the provider receives no tools at all (activeTools:
            // []) plus toolChoice "none", so it can only write text from the
            // tool results already in the conversation.
            const maxSteps = resolveMaxSteps(config.aiMaxSteps);
            const finalStepInstructions = `${system}\n\n${FINAL_STEP_GUIDANCE}`;
            const result = streamText({
              model,
              system,
              messages: modelMessages,
              tools,
              stopWhen: stepCountIs(maxSteps),
              prepareStep: ({ stepNumber }) =>
                stepNumber >= maxSteps - 1
                  ? {
                      toolChoice: "none",
                      activeTools: [],
                      instructions: finalStepInstructions,
                    }
                  : {},
              abortSignal,
              maxRetries: 0,
              timeout: {
                totalMs: config.aiStreamTimeoutMs ?? 60000,
                toolMs: (config.mcpTimeoutMs ?? 8000) + 2500,
              },
            });

            const source = result.toUIMessageStream({
              sendReasoning: false,
              sendSources: false,
              onError: (error) => streamErrorMessage(error),
            });
            const reader = source.getReader();
            let wroteText = false;
            let wroteError = false;
            try {
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (abortSignal?.aborted) break;
                if (value?.type === "text-delta" && String(value.delta ?? "").trim() !== "") {
                  wroteText = true;
                }
                if (value?.type === "error") wroteError = true;
                writer.write(value);
              }
            } catch (error) {
              wroteError = true;
              writer.write({ type: "error", errorText: streamErrorMessage(error) });
            } finally {
              try {
                await reader.cancel();
              } catch {
                /* source stream already closed */
              }
            }
            // Guarantee a readable, honest assistant reply when the model ends
            // the turn without any text (for example an empty final step).
            if (!wroteText && !wroteError && !abortSignal?.aborted) {
              writer.write({ type: "text-start", id: "fallback-text" });
              writer.write({ type: "text-delta", id: "fallback-text", delta: EMPTY_FINAL_STEP_TEXT });
              writer.write({ type: "text-end", id: "fallback-text" });
            }
          } catch (error) {
            writer.write({ type: "error", errorText: streamErrorMessage(error) });
          } finally {
            await session.close();
          }
        },
        onError: (error) => streamErrorMessage(error),
      });
    } catch (error) {
      await session.close();
      throw error;
    }
  }

  /**
   * Places the pending order for (authenticated user, conversationId) after
   * explicit user confirmation. The confirmationId never leaves the server.
   */
  async function confirm({ userId, conversationId, token, approvedOverLimit = false, abortSignal }) {
    const conversation = normalizeConversationId(conversationId, { required: true });
    const pending = store.beginConfirm(userId, conversation, {
      approvedOverLimit: approvedOverLimit === true,
    });

    const mcpUrl = config.mcpUrl ?? "http://127.0.0.1:5001/mcp";
    const timeoutMs = config.mcpTimeoutMs ?? 8000;
    let session;
    try {
      session = await withDeadline(
        openSession(token),
        timeoutMs + 1000,
        () => new AppError(503, "MCP_UNAVAILABLE", "Genie's MCP tools are unavailable right now."),
      );
    } catch (error) {
      // place_order was never sent; let the user retry the same preview once
      // the MCP server is reachable again (until the confirmation expires).
      store.revertToPending(userId, conversation);
      throw error;
    }

    try {
      // Verify the cart has not changed since preview using a fresh MCP read.
      let cartData;
      try {
        cartData = await withDeadline(
          session.callTool({ name: "view_cart", input: {}, signal: abortSignal }),
          timeoutMs + 500,
          () => new McpToolError("MCP_TIMEOUT", "The commerce tool timed out. Please try again."),
        );
      } catch (error) {
        store.revertToPending(userId, conversation);
        throw new AppError(
          503,
          error instanceof McpToolError && error.code === "MCP_TIMEOUT"
            ? "MCP_TIMEOUT"
            : "CART_VERIFICATION_FAILED",
          "Genie could not verify your cart with the MCP server. Please try again.",
        );
      }

      const currentSignature = extractCartSignature(cartData);
      if (currentSignature === null) {
        store.revertToPending(userId, conversation);
        throw new AppError(
          502,
          "CART_VERIFICATION_FAILED",
          "Genie could not verify your cart with the MCP server. Please try again.",
        );
      }
      if (now() >= Date.parse(pending.expiresAt)) {
        store.markExpired(userId, conversation);
        throw conflict(
          "CONFIRMATION_EXPIRED",
          "This preview has expired. Ask Genie to preview the order again.",
        );
      }
      if (currentSignature !== pending.cartSignature) {
        store.markInvalidated(userId, conversation, "cart_changed");
        throw conflict(
          "PREVIEW_INVALIDATED",
          "Your cart changed after the preview. Ask Genie to preview the order again.",
          { reason: "cart_changed" },
        );
      }

      let placement;
      try {
        placement = await withDeadline(
          session.callTool({
            name: "place_order",
            input: {
              confirmationId: pending.confirmationId,
              approvedOverLimit: pending.approvalRequired === true && approvedOverLimit === true,
            },
            signal: abortSignal,
          }),
          timeoutMs + 500,
          () => new McpToolError("MCP_TIMEOUT", "The commerce tool timed out. Please try again."),
        );
      } catch (error) {
        return handlePlacementToolError({ error, store, userId, conversation });
      }

      const order = placement?.order;
      if (!order || typeof order !== "object" || typeof order.id !== "string") {
        store.markFailed(userId, conversation, { code: "INVALID_PLACEMENT_RESPONSE" });
        throw new AppError(
          502,
          "PLACEMENT_FAILED",
          "The order response was incomplete. Check Track orders before trying again.",
        );
      }

      store.markPlaced(userId, conversation, order);
      return {
        order,
        notice:
          typeof placement.notice === "string"
            ? placement.notice
            : "Order placed in simulated commerce mode.",
      };
    } finally {
      await session.close();
    }
  }

  return {
    store,
    status,
    chat,
    confirm,
    close: () => store.clear(),
    // Exposed for tests that need to inspect config-driven URL handling.
    mcpUrl: config.mcpUrl ?? "http://127.0.0.1:5001/mcp",
  };
}

function handlePlacementToolError({ error, store, userId, conversation }) {
  const code = error?.code || "PLACEMENT_FAILED";
  if (code === "CONFIRMATION_CART_CHANGED") {
    store.markInvalidated(userId, conversation, "cart_changed");
    throw conflict(
      "PREVIEW_INVALIDATED",
      "Your cart changed after the preview. Ask Genie to preview the order again.",
      { reason: "cart_changed" },
    );
  }
  if (code === "CONFIRMATION_EXPIRED") {
    store.markExpired(userId, conversation);
    throw conflict(
      "CONFIRMATION_EXPIRED",
      "This preview has expired. Ask Genie to preview the order again.",
    );
  }
  if (code === "CONFIRMATION_USED") {
    store.markFailed(userId, conversation, { code });
    throw conflict(
      "CONFIRMATION_USED",
      "This order confirmation was already used. Check Track orders or ask Genie for a new preview.",
    );
  }
  if (code === "INVALID_CONFIRMATION") {
    store.markFailed(userId, conversation, { code });
    throw conflict(
      "CONFIRMATION_INVALID",
      "This order confirmation is no longer valid. Ask Genie to preview the order again.",
    );
  }
  if (code === "APPROVAL_REQUIRED") {
    store.markFailed(userId, conversation, { code });
    throw new AppError(
      422,
      "APPROVAL_REQUIRED",
      "This order needs explicit approval of the over-limit amount. Ask Genie to preview it again and approve it on the confirmation control.",
      error.details,
    );
  }
  if (["MCP_TIMEOUT", "MCP_UNAVAILABLE", "BACKEND_UNAVAILABLE", "REQUEST_CANCELLED"].includes(code)) {
    // The request may have reached the backend before the failure, so never
    // silently retry: the confirmation is marked failed and the user is asked
    // to check orders before previewing again.
    store.markFailed(userId, conversation, { code });
    throw new AppError(
      503,
      code === "MCP_TIMEOUT" ? "PLACEMENT_TIMEOUT" : "PLACEMENT_UNAVAILABLE",
      "Genie could not confirm whether the order was placed. Check Track orders before trying again.",
    );
  }

  store.markFailed(userId, conversation, { code });
  const status =
    Number.isInteger(error?.toolStatus) && error.toolStatus >= 400 && error.toolStatus < 500
      ? error.toolStatus
      : 409;
  throw new AppError(
    status,
    code,
    error?.message || "The order could not be placed.",
    error?.details,
  );
}
