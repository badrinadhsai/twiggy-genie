/**
 * Backend configuration loaded from environment variables.
 * Never commit real secrets. DATABASE_URL is required by the server process;
 * tests inject their own database adapter and config overrides.
 */
import "dotenv/config";

function numberFromEnv(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function trimEnv(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function loadConfig(overrides = {}) {
  const config = {
    nodeEnv: process.env.NODE_ENV ?? "development",
    port: numberFromEnv(process.env.PORT, 4000),
    databaseUrl: process.env.DATABASE_URL ?? "",
    corsOrigins: (process.env.CORS_ORIGIN ?? "http://localhost:5173")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
    sessionTtlHours: numberFromEnv(process.env.SESSION_TTL_HOURS, 168),
    confirmationTtlSeconds: numberFromEnv(process.env.CONFIRMATION_TTL_SECONDS, 600),
    travelSpeedKmh: numberFromEnv(process.env.TRAVEL_SPEED_KMH, 20),
    logRequests: process.env.LOG_REQUESTS !== "false",

    // ---- Phase 5: AI Genie agent (all secrets stay in backend env only) ----
    mcpUrl: trimEnv(process.env.MCP_URL) || "http://127.0.0.1:5001/mcp",
    mcpTimeoutMs: clamp(numberFromEnv(process.env.MCP_TIMEOUT_MS, 8000), 500, 60000),
    aiProvider: trimEnv(process.env.AI_PROVIDER),
    aiProviderApiKey: trimEnv(process.env.AI_PROVIDER_API_KEY),
    aiProviderBaseUrl: trimEnv(process.env.AI_PROVIDER_BASE_URL),
    aiModelId: trimEnv(process.env.AI_MODEL_ID),
    // Total model generations per turn. The runtime reserves the last allowed
    // step for a tool-free final answer, so 8 permits up to 7 tool steps.
    aiMaxSteps: clamp(Math.floor(numberFromEnv(process.env.AI_MAX_STEPS, 8)), 1, 12),
    aiMaxHistoryMessages: clamp(
      Math.floor(numberFromEnv(process.env.AI_MAX_HISTORY_MESSAGES, 16)),
      1,
      40,
    ),
    aiMaxMessageChars: clamp(
      Math.floor(numberFromEnv(process.env.AI_MAX_MESSAGE_CHARS, 2000)),
      100,
      8000,
    ),
    aiStreamTimeoutMs: clamp(
      numberFromEnv(process.env.AI_STREAM_TIMEOUT_MS, 60000),
      1000,
      180000,
    ),
    agentConversationTtlMs:
      clamp(numberFromEnv(process.env.AGENT_CONVERSATION_TTL_MINUTES, 60), 1, 24 * 60) * 60 * 1000,
    agentMaxConversations: clamp(
      Math.floor(numberFromEnv(process.env.AGENT_MAX_CONVERSATIONS, 500)),
      1,
      5000,
    ),
    ...overrides,
  };
  return config;
}

export const DEFAULT_PRICING = Object.freeze({
  deliveryFee: 39,
  freeDeliveryThreshold: 499,
  taxRate: 0.05,
  approvalThreshold: 2000,
});

export const DATASET_DIR = new URL("../../../data/", import.meta.url);
