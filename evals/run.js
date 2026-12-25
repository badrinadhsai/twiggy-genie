#!/usr/bin/env node
/**
 * Twiggy Genie — Phase 7 Evaluation Harness CLI.
 *
 * Runs original data/intents.json intents end-to-end against an isolated
 * Express backend (PGlite PostgreSQL seeded with the unmodified 120 restaurants
 * and 3,000 dishes) + the real compiled Streamable HTTP MCP server + the real
 * Genie agent runtime.
 *
 * Usage:
 *   node evals/run.js --mode scripted-e2e
 *   node evals/run.js --mode live-gemini --ids 1-13 --delay-ms 1500
 *   node evals/run.js --mode both --ids 1-13
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "../backend/node_modules/dotenv/lib/main.js";
import { createTestContext, signupUser } from "../backend/tests/helpers.js";
import { createAgentRuntime } from "../backend/src/agent/runtime.js";
import { createAgentModel, resolveProviderConfig } from "../backend/src/agent/provider.js";
import { loadConfig } from "../backend/src/config/env.js";
import { startMcpServer } from "../mcp-server/dist/index.js";
import { loadIntents, parseIdSpec, selectIntents } from "./src/intents.js";
import { createDeterministicEvalModel, SCRIPTED_MODEL_ID, SCRIPTED_PROVIDER } from "./src/scriptedModel.js";
import { createUsageMeter } from "./src/usageMeter.js";
import { extractTraceFromSse, parseUiSse } from "./src/sse.js";
import { evaluateIntentOutcome } from "./src/evaluator.js";
import { computeMetrics } from "./src/metrics.js";
import { runSupplementaryProbes } from "./src/supplementary.js";
import { renderMarkdownReport, writeJsonResult, writeMarkdownReport } from "./src/report.js";
import { redactDeep, redactText } from "./src/redaction.js";

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(MODULE_DIR, "..");
const RESULTS_DIR = path.join(MODULE_DIR, "results");
const REPORT_PATH = path.join(MODULE_DIR, "REPORT.md");
const BACKEND_ENV_PATH = path.join(PROJECT_ROOT, "backend", ".env");

function parseArgs(argv) {
  const args = {
    mode: "scripted-e2e",
    ids: null,
    limit: null,
    delayMs: 1200,
    skipSupplementary: false,
    quiet: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--mode") args.mode = argv[++i];
    else if (token === "--ids") args.ids = parseIdSpec(argv[++i]);
    else if (token === "--limit") args.limit = Number(argv[++i]);
    else if (token === "--delay-ms") args.delayMs = Math.max(0, Number(argv[++i]) || 0);
    else if (token === "--skip-supplementary") args.skipSupplementary = true;
    else if (token === "--quiet") args.quiet = true;
    else throw new Error(`Unknown CLI flag: ${token}`);
  }

  if (!["scripted-e2e", "live-gemini", "both"].includes(args.mode)) {
    throw new Error(`Invalid --mode "${args.mode}". Use scripted-e2e, live-gemini, or both.`);
  }
  return args;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function apiGet(baseUrl, apiPath, token) {
  const response = await fetch(`${baseUrl}/api${apiPath}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return response.json().catch(() => null);
}

async function startEvalStack({ mode }) {
  const ctx = await createTestContext({
    confirmationTtlSeconds: 600,
    logRequests: false,
  });

  const httpServer = await new Promise((resolve, reject) => {
    const server = ctx.app.listen(0, "127.0.0.1", () => resolve(server));
    server.once("error", reject);
  });
  const baseUrl = `http://127.0.0.1:${httpServer.address().port}`;

  const mcpServer = await startMcpServer({
    host: "127.0.0.1",
    port: 0,
    backendUrl: baseUrl,
    backendTimeoutMs: 10000,
    sessionIdleMs: 120_000,
    logRequests: false,
    corsOrigins: ["*"],
  });
  const mcpUrl = `http://127.0.0.1:${mcpServer.server.address().port}/mcp`;

  let activeModel = null;
  let providerInfo = { provider: SCRIPTED_PROVIDER, model: SCRIPTED_MODEL_ID };
  let usageMeter = null;
  let secretKey = null;

  if (mode === "live-gemini") {
    if (existsSync(BACKEND_ENV_PATH)) {
      dotenv.config({ path: BACKEND_ENV_PATH, override: false });
    }
    const envConfig = loadConfig();
    const resolved = resolveProviderConfig(envConfig);
    if (!resolved.configured) {
      throw new Error(
        `Live provider not configured (${resolved.reason}). Set AI_PROVIDER_API_KEY in backend/.env.`,
      );
    }
    const built = createAgentModel(envConfig);
    if (!built.model) {
      throw new Error("Could not construct live language model from backend/.env.");
    }
    secretKey = envConfig.aiProviderApiKey;
    usageMeter = createUsageMeter(built.model);
    activeModel = usageMeter.model;
    providerInfo = { provider: resolved.provider, model: resolved.model };
  }

  const delegatingModel = {
    specificationVersion: "v3",
    provider: providerInfo.provider,
    modelId: providerInfo.model,
    supportedUrls: {},
    doGenerate: async (options) => activeModel.doGenerate(options),
    doStream: async (options) => activeModel.doStream(options),
  };

  const runtime = createAgentRuntime({
    config: {
      ...ctx.config,
      mcpUrl,
      mcpTimeoutMs: 10000,
      aiProvider: providerInfo.provider,
      aiProviderApiKey: mode === "live-gemini" ? secretKey : "eval-local-deterministic",
      aiModelId: providerInfo.model,
      aiMaxSteps: 8,
      aiMaxHistoryMessages: 16,
      aiMaxMessageChars: 2000,
      aiStreamTimeoutMs: 60000,
    },
    model: delegatingModel,
  });
  ctx.app.locals.genieRuntime = runtime;

  return {
    ctx,
    app: ctx.app,
    baseUrl,
    mcpUrl,
    runtime,
    providerInfo,
    usageMeter,
    secretKey,
    setModel(m) {
      activeModel = m;
    },
    async close() {
      runtime.close();
      await mcpServer.close();
      await new Promise((resolve) => {
        httpServer.close(resolve);
        httpServer.closeAllConnections?.();
      });
      await ctx.close();
    },
  };
}

export async function runIntentSuite({
  intents,
  intentsMeta,
  mode = "scripted-e2e",
  delayMs = 0,
  runSupplementary = false,
  log = () => {},
}) {
  const isLiveLlm = mode === "live-gemini";
  const stack = await startEvalStack({ mode });
  const results = [];
  let supplementary = null;

  try {
    const runId = `${mode}-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    for (let i = 0; i < intents.length; i += 1) {
      const intent = intents[i];
      if (isLiveLlm && delayMs > 0 && i > 0) {
        await sleep(delayMs);
      }

      const user = await signupUser(stack.app, {
        name: `Eval User ${intent.id}`,
        city: intent.profile.city ?? "Bengaluru",
        address: `1 Eval Lane, ${intent.profile.city ?? "Bengaluru"}`,
        diet: intent.profile.diet ?? "veg",
        allergens: Array.isArray(intent.profile.allergens) ? intent.profile.allergens : [],
        budget: Number.isFinite(Number(intent.profile.budget)) ? Number(intent.profile.budget) : 500,
      });
      if (user.response.status !== 201) {
        throw new Error(`Disposable signup failed for intent ${intent.id}: HTTP ${user.response.status}`);
      }

      if (isLiveLlm) {
        stack.usageMeter.reset();
      } else {
        stack.setModel(createDeterministicEvalModel(intent));
      }

      const conversationId = `eval-intent-${intent.id}-${Date.now()}`;
      const startedAt = performance.now();
      let httpStatus = null;
      let rawStream = "";
      let parsedTrace = {
        reply: "",
        preview: null,
        runtimeError: null,
        toolEvents: [],
        toolCallCount: 0,
      };

      try {
        const response = await fetch(`${stack.baseUrl}/api/genie/chat`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${user.token}`,
            "Content-Type": "application/json",
            Accept: "text/event-stream",
          },
          body: JSON.stringify({
            conversationId,
            messages: [
              {
                id: `u-${intent.id}`,
                role: "user",
                parts: [{ type: "text", text: intent.text }],
              },
            ],
          }),
        });
        httpStatus = response.status;
        rawStream = await response.text();
        if (httpStatus === 200) {
          parsedTrace = extractTraceFromSse(parseUiSse(rawStream));
        } else {
          parsedTrace.runtimeError = `HTTP ${httpStatus}: ${rawStream.slice(0, 200)}`;
        }
      } catch (error) {
        parsedTrace.runtimeError = error.message || String(error);
      }

      const latencyMs = Math.round(performance.now() - startedAt);
      const cartResp = await apiGet(stack.baseUrl, "/cart", user.token);
      const ordersResp = await apiGet(stack.baseUrl, "/orders", user.token);
      const cart = cartResp?.cart ?? { items: [], totals: { total: 0 } };
      const ordersCount = Array.isArray(ordersResp?.data) ? ordersResp.data.length : 0;

      const knownSecrets = [user.token];
      if (stack.secretKey) knownSecrets.push(stack.secretKey);

      const evaluation = evaluateIntentOutcome(
        intent,
        { ...parsedTrace, rawStream, cart, ordersCount },
        { knownSecrets },
      );

      const usage = isLiveLlm
        ? stack.usageMeter.summary()
        : { available: false, steps: null, stepsWithUsage: 0, inputTokens: null, outputTokens: null, totalTokens: null };

      const row = {
        intentId: intent.id,
        city: intent.profile.city,
        diet: intent.profile.diet,
        allergens: intent.profile.allergens ?? [],
        budget: intent.profile.budget ?? null,
        text: intent.text,
        expect: intent.expect,
        httpStatus,
        passed: evaluation.passed,
        checks: evaluation.checks,
        violations: evaluation.violations,
        constraintViolationCount: evaluation.constraintViolationCount,
        notes: evaluation.notes,
        runtimeError: parsedTrace.runtimeError,
        toolCallCount: parsedTrace.toolCallCount,
        toolEvents: parsedTrace.toolEvents.map((e) => ({
          toolName: e.toolName,
          input: redactDeep(e.input),
          isError: e.isError,
          errorText: e.errorText ? redactText(e.errorText) : null,
        })),
        latencyMs,
        usage,
        cartSummary: {
          restaurantId: cart.restaurantId ?? null,
          itemCount: cart.totals?.itemCount ?? 0,
          total: cart.totals?.total ?? 0,
          items: (cart.items ?? []).map((item) => ({
            dishId: item.dishId,
            name: item.dish?.name,
            qty: item.qty,
            vegType: item.dish?.vegType,
            jainFriendly: item.dish?.jainFriendly,
            allergens: item.dish?.allergens,
          })),
        },
        previewSummary: parsedTrace.preview
          ? {
              restaurantId: parsedTrace.preview.restaurant?.id ?? null,
              total: parsedTrace.preview.totals?.total ?? null,
              approvalRequired: parsedTrace.preview.approvalRequired === true,
            }
          : null,
        ordersCount,
        reply: redactText(parsedTrace.reply),
      };

      results.push(row);
      log(
        `[${mode}] #${String(intent.id).padStart(2, "0")} ${row.passed ? "PASS" : "FAIL"} | tools=${row.toolCallCount} | ${row.latencyMs}ms | violations=${row.constraintViolationCount} | ${intent.text}`,
      );
    }

    if (runSupplementary) {
      log(`[${mode}] Running supplementary guardrail & lifecycle probes...`);
      supplementary = await runSupplementaryProbes({
        app: stack.app,
        baseUrl: stack.baseUrl,
        mcpUrl: stack.mcpUrl,
        runtime: stack.runtime,
      });
      log(
        `[${mode}] Supplementary probes: ${supplementary.passed}/${supplementary.total} passed.`,
      );
    }

    const metrics = computeMetrics(results, { isLiveLlm });
    return {
      runId,
      timestamp: new Date().toISOString(),
      mode,
      isLiveLlm,
      provider: stack.providerInfo.provider,
      model: stack.providerInfo.model,
      target: "isolated Express backend + PGlite PostgreSQL + real compiled Streamable HTTP MCP server",
      dataset: {
        intentsPath: "data/intents.json",
        intentsSha256: intentsMeta.sha256,
        totalAvailableIntents: intentsMeta.count,
        executedIntents: intents.length,
        restaurantsImported: stack.ctx.importReport?.restaurants?.total ?? 120,
        dishesImported: stack.ctx.importReport?.dishes?.total ?? 3000,
      },
      metrics,
      results,
      supplementary,
    };
  } finally {
    await stack.close();
  }
}

function readExistingJson(filePath) {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const intentsMeta = loadIntents();
  const log = args.quiet ? () => {} : (line) => console.log(line);

  let scriptedRun = readExistingJson(path.join(RESULTS_DIR, "scripted-e2e-latest.json"));
  let liveRun = readExistingJson(path.join(RESULTS_DIR, "live-gemini-latest.json"));
  let supplementary = scriptedRun?.supplementary ?? null;

  if (args.mode === "scripted-e2e" || args.mode === "both") {
    const selected = selectIntents(intentsMeta.intents, {
      ids: args.mode === "scripted-e2e" ? args.ids : null,
      limit: args.mode === "scripted-e2e" ? args.limit : null,
    });
    scriptedRun = await runIntentSuite({
      intents: selected,
      intentsMeta,
      mode: "scripted-e2e",
      delayMs: 0,
      runSupplementary: !args.skipSupplementary,
      log,
    });
    supplementary = scriptedRun.supplementary;
    writeJsonResult(path.join(RESULTS_DIR, "scripted-e2e-latest.json"), scriptedRun);
    log(
      `Scripted E2E complete: ${scriptedRun.metrics.passedIntents}/${scriptedRun.metrics.totalIntents} passed, ${scriptedRun.metrics.constraintViolations.total} violation(s).`,
    );
  }

  if (args.mode === "live-gemini" || args.mode === "both") {
    const selected = selectIntents(intentsMeta.intents, {
      ids: args.ids,
      limit: args.limit,
    });
    liveRun = await runIntentSuite({
      intents: selected,
      intentsMeta,
      mode: "live-gemini",
      delayMs: args.delayMs,
      runSupplementary: args.mode === "live-gemini" && !args.skipSupplementary,
      log,
    });
    if (liveRun.supplementary) supplementary = liveRun.supplementary;
    writeJsonResult(path.join(RESULTS_DIR, "live-gemini-latest.json"), liveRun);
    log(
      `Live Gemini complete: ${liveRun.metrics.passedIntents}/${liveRun.metrics.totalIntents} passed, ${liveRun.metrics.constraintViolations.total} violation(s).`,
    );
  }

  const markdown = renderMarkdownReport({ scriptedRun, liveRun, supplementary });
  writeMarkdownReport(REPORT_PATH, markdown);
  log(`Saved report to evals/REPORT.md`);
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((error) => {
    console.error("Evaluation failed:", redactText(error.message || error));
    process.exit(1);
  });
}
