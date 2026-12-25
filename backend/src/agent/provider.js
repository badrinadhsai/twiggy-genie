/**
 * AI provider resolution for the Genie agent.
 *
 * Only free-tier friendly, OpenAI-compatible or first-party AI SDK providers
 * are supported. The API key is read from backend environment variables and
 * is never returned by the status endpoint or logged.
 */
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

export const SUPPORTED_PROVIDERS = Object.freeze([
  "google",
  "groq",
  "openrouter",
  "openai-compatible",
]);

const DEFAULT_MODELS = Object.freeze({
  google: "gemini-3.5-flash-lite",
  groq: "llama-3.3-70b-versatile",
  openrouter: "",
  "openai-compatible": "",
});

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

function normalizeProvider(value) {
  return String(value ?? "").trim().toLowerCase();
}

function inferProvider(baseUrl) {
  if (/openrouter\.ai/i.test(baseUrl)) return "openrouter";
  if (/generativelanguage\.googleapis\.com/i.test(baseUrl)) return "google";
  if (/api\.groq\.com/i.test(baseUrl)) return "groq";
  if (baseUrl) return "openai-compatible";
  return "google";
}

/**
 * Resolves provider/model/base URL/key without making any network call.
 * Returns a non-secret descriptor (never includes the API key).
 */
export function resolveProviderConfig(config = {}) {
  const baseUrl = String(config.aiProviderBaseUrl ?? "")
    .trim()
    .replace(/\/+$/, "");
  const explicitProvider = normalizeProvider(config.aiProvider);
  const provider = explicitProvider || inferProvider(baseUrl);
  const modelId = String(config.aiModelId ?? "").trim() || DEFAULT_MODELS[provider] || "";
  const apiKey = String(config.aiProviderApiKey ?? "").trim();

  let reason = null;
  if (!SUPPORTED_PROVIDERS.includes(provider)) {
    reason = "unsupported_provider";
  } else if (!apiKey) {
    reason = "missing_api_key";
  } else if (!modelId) {
    reason = "missing_model_id";
  } else if (provider === "openai-compatible" && !baseUrl) {
    reason = "missing_base_url";
  }

  return {
    configured: reason === null,
    provider,
    model: modelId || null,
    baseUrl: provider === "openrouter" ? baseUrl || OPENROUTER_BASE_URL : baseUrl || null,
    apiKey,
    reason,
  };
}

/** Public, non-secret status for GET /api/genie/status and the frontend banner. */
export function publicProviderStatus(config = {}) {
  const resolved = resolveProviderConfig(config);
  return {
    configured: resolved.configured,
    provider: resolved.provider,
    model: resolved.model,
  };
}

/**
 * Creates an AI SDK LanguageModel from backend configuration, or returns null
 * when the provider is not fully configured.
 */
export function createAgentModel(config = {}) {
  const resolved = resolveProviderConfig(config);
  if (!resolved.configured) return { model: null, info: resolved };

  const { provider, model: modelId, apiKey, baseUrl } = resolved;
  let model = null;

  if (provider === "google") {
    const google = createGoogleGenerativeAI({
      apiKey,
      ...(baseUrl ? { baseURL: baseUrl } : {}),
    });
    model = google(modelId);
  } else if (provider === "groq") {
    const groq = createGroq({
      apiKey,
      ...(baseUrl ? { baseURL: baseUrl } : {}),
    });
    model = groq(modelId);
  } else if (provider === "openrouter" || provider === "openai-compatible") {
    const compatible = createOpenAICompatible({
      name: provider === "openrouter" ? "openrouter" : "openai-compatible",
      apiKey,
      baseURL: baseUrl || OPENROUTER_BASE_URL,
    });
    model = compatible(modelId);
  }

  return { model, info: resolved };
}
