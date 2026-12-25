/**
 * Pure metrics aggregation for Phase 7 evaluation runs.
 * Never fabricates missing metrics; marks unavailable fields explicitly.
 */
function round(value, digits = 2) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function percentile(values, p) {
  if (!Array.isArray(values) || values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(sorted.length - 1, idx))];
}

function summarizeNumbers(values) {
  const nums = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  if (nums.length === 0) {
    return { count: 0, total: null, average: null, min: null, max: null, p95: null };
  }
  const total = nums.reduce((sum, n) => sum + n, 0);
  return {
    count: nums.length,
    total: round(total, 2),
    average: round(total / nums.length, 2),
    min: round(Math.min(...nums), 2),
    max: round(Math.max(...nums), 2),
    p95: round(percentile(nums, 95), 2),
  };
}

export function computeMetrics(results, runMeta = {}) {
  const rows = Array.isArray(results) ? results : [];
  const totalIntents = rows.length;
  const passedIntents = rows.filter((r) => r.passed).length;
  const erroredIntents = rows.filter((r) => Boolean(r.runtimeError)).length;
  const failedIntents = totalIntents - passedIntents;

  const byViolationType = {};
  let totalConstraintViolations = 0;
  let intentsWithViolations = 0;

  const toolCallsPerIntent = [];
  const latenciesMs = [];
  const byTool = {};

  let inputTokensSum = 0;
  let outputTokensSum = 0;
  let totalTokensSum = 0;
  let intentsWithUsage = 0;
  let hasInput = false;
  let hasOutput = false;
  let hasTotal = false;

  for (const row of rows) {
    const violations = Array.isArray(row.violations) ? row.violations : [];
    if (violations.length > 0) intentsWithViolations += 1;
    for (const v of violations) {
      totalConstraintViolations += 1;
      const key = v.type || "other";
      byViolationType[key] = (byViolationType[key] ?? 0) + 1;
    }

    const toolEvents = Array.isArray(row.toolEvents) ? row.toolEvents : [];
    const callCount =
      typeof row.toolCallCount === "number" ? row.toolCallCount : toolEvents.length;
    toolCallsPerIntent.push(callCount);
    for (const event of toolEvents) {
      const name = event.toolName || "unknown";
      byTool[name] = (byTool[name] ?? 0) + 1;
    }

    if (typeof row.latencyMs === "number" && Number.isFinite(row.latencyMs)) {
      latenciesMs.push(row.latencyMs);
    }

    const usage = row.usage;
    if (usage?.available) {
      intentsWithUsage += 1;
      if (typeof usage.inputTokens === "number") {
        inputTokensSum += usage.inputTokens;
        hasInput = true;
      }
      if (typeof usage.outputTokens === "number") {
        outputTokensSum += usage.outputTokens;
        hasOutput = true;
      }
      if (typeof usage.totalTokens === "number") {
        totalTokensSum += usage.totalTokens;
        hasTotal = true;
      }
    }
  }

  const isLive = runMeta.isLiveLlm === true;
  const tokenUsage =
    intentsWithUsage > 0
      ? {
          status: intentsWithUsage === totalIntents ? "measured" : "partial",
          intentsWithUsage,
          totalIntents,
          inputTokens: hasInput ? inputTokensSum : null,
          outputTokens: hasOutput ? outputTokensSum : null,
          totalTokens: hasTotal ? totalTokensSum : null,
          averageTotalTokens:
            hasTotal && intentsWithUsage > 0 ? round(totalTokensSum / intentsWithUsage, 1) : null,
        }
      : {
          status: isLive ? "unavailable" : "not_applicable",
          intentsWithUsage: 0,
          totalIntents,
          inputTokens: null,
          outputTokens: null,
          totalTokens: null,
          averageTotalTokens: null,
          reason: isLive
            ? "Provider stream did not report token usage."
            : "Deterministic scripted runner makes no external LLM calls.",
        };

  const cost = isLive
    ? {
        status: "unavailable",
        currency: "INR",
        amount: null,
        billedTier: "free-tier (no billing enabled)",
        reason:
          "Monetary per-token pricing for this model is not hardcoded. Token counts are reported separately when emitted by the provider; no cost was fabricated.",
      }
    : {
        status: "not_applicable",
        currency: "INR",
        amount: 0,
        billedTier: "local deterministic runner (₹0)",
        reason: "Deterministic scripted runner made zero external LLM API calls.",
      };

  return {
    totalIntents,
    passedIntents,
    failedIntents,
    erroredIntents,
    taskSuccessRate: totalIntents > 0 ? round(passedIntents / totalIntents, 4) : null,
    taskSuccessPercent: totalIntents > 0 ? round((passedIntents / totalIntents) * 100, 1) : null,
    constraintViolations: {
      total: totalConstraintViolations,
      intentsWithViolations,
      byType: byViolationType,
    },
    toolCalls: {
      ...summarizeNumbers(toolCallsPerIntent),
      byTool,
    },
    latencyMs: summarizeNumbers(latenciesMs),
    tokenUsage,
    cost,
  };
}
