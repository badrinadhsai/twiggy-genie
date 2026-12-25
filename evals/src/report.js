/**
 * Machine-readable JSON + human-readable Markdown report generator for Phase 7.
 * All outputs pass through redaction before being written to disk.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { redactDeep, redactText } from "./redaction.js";

function fmt(value, suffix = "") {
  if (value === null || value === undefined) return "unavailable";
  return `${value}${suffix}`;
}

function escapeMd(value) {
  return String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

export function writeJsonResult(filePath, payload) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  const safe = redactDeep(payload);
  writeFileSync(filePath, `${JSON.stringify(safe, null, 2)}\n`, "utf8");
  return filePath;
}

function renderRunSection(title, run) {
  if (!run) return [];
  const m = run.metrics;
  const lines = [
    `## ${title}`,
    "",
    `- **Run ID:** \`${run.runId}\``,
    `- **Timestamp:** ${run.timestamp}`,
    `- **Execution mode:** \`${run.mode}\` (${run.isLiveLlm ? "LIVE LLM inference" : "deterministic scripted policy — NOT live LLM"})`,
    `- **Provider / Model:** \`${run.provider}\` / \`${run.model}\``,
    `- **Target environment:** ${run.target}`,
    `- **Source intents:** \`data/intents.json\` (SHA-256 \`${run.dataset.intentsSha256}\`, ${run.dataset.totalAvailableIntents} total; **${m.totalIntents} executed** in this run)`,
    "",
    "### Summary metrics",
    "",
    "| Metric | Value |",
    "| --- | --- |",
    `| Task success rate | **${m.passedIntents}/${m.totalIntents}** (${fmt(m.taskSuccessPercent, "%")}) |`,
    `| Failed / errored intents | ${m.failedIntents} failed (${m.erroredIntents} runtime error) |`,
    `| Constraint violations | **${m.constraintViolations.total}** across ${m.constraintViolations.intentsWithViolations} intent(s) |`,
    `| Average tool calls / intent | ${fmt(m.toolCalls.average)} (min ${fmt(m.toolCalls.min)}, max ${fmt(m.toolCalls.max)}, p95 ${fmt(m.toolCalls.p95)}, total ${fmt(m.toolCalls.total)}) |`,
    `| Average latency / intent | ${fmt(m.latencyMs.average, " ms")} (min ${fmt(m.latencyMs.min, " ms")}, max ${fmt(m.latencyMs.max, " ms")}, p95 ${fmt(m.latencyMs.p95, " ms")}) |`,
    `| Token usage | ${m.tokenUsage.status === "measured" || m.tokenUsage.status === "partial" ? `${m.tokenUsage.inputTokens ?? "unavailable"} in / ${m.tokenUsage.outputTokens ?? "unavailable"} out / ${m.tokenUsage.totalTokens ?? "unavailable"} total (avg ${fmt(m.tokenUsage.averageTotalTokens)} / intent)` : `${m.tokenUsage.status} — ${m.tokenUsage.reason}`} |`,
    `| API / model cost | ${m.cost.status === "not_applicable" ? `₹0 (not applicable — ${m.cost.reason})` : `${m.cost.status} (${m.cost.billedTier}) — ${m.cost.reason}`} |`,
    "",
  ];

  const violationEntries = Object.entries(m.constraintViolations.byType);
  if (violationEntries.length > 0) {
    lines.push("### Constraint violations by type", "");
    lines.push("| Violation type | Count |", "| --- | ---: |");
    for (const [type, count] of violationEntries) {
      lines.push(`| \`${type}\` | ${count} |`);
    }
    lines.push("");
  }

  const toolEntries = Object.entries(m.toolCalls.byTool).sort((a, b) => b[1] - a[1]);
  if (toolEntries.length > 0) {
    lines.push("### Tool call breakdown", "");
    lines.push("| Tool | Calls |", "| --- | ---: |");
    for (const [tool, count] of toolEntries) {
      lines.push(`| \`${tool}\` | ${count} |`);
    }
    lines.push("");
  }

  const failed = run.results.filter((r) => !r.passed);
  lines.push("### Failed intents", "");
  if (failed.length === 0) {
    lines.push("None — all executed intents passed.", "");
  } else {
    lines.push("| ID | City | Intent | Failed checks / reason |", "| ---: | --- | --- | --- |");
    for (const row of failed) {
      const reasons = row.checks
        .filter((c) => !c.ok)
        .map((c) => `${c.name}: ${c.detail}`)
        .join("; ");
      lines.push(
        `| ${row.intentId} | ${escapeMd(row.city)} | ${escapeMd(row.text)} | ${escapeMd(redactText(reasons))} |`,
      );
    }
    lines.push("");
  }

  lines.push("### Per-intent results", "");
  lines.push(
    "| ID | City | Diet | Allergens | Result | Tools | Latency (ms) | Violations | Intent |",
    "| ---: | --- | --- | --- | --- | ---: | ---: | ---: | --- |",
  );
  for (const row of run.results) {
    lines.push(
      `| ${row.intentId} | ${escapeMd(row.city)} | ${escapeMd(row.diet)} | ${escapeMd((row.allergens ?? []).join(", ") || "none")} | ${row.passed ? "PASS" : "FAIL"} | ${row.toolCallCount} | ${row.latencyMs} | ${row.constraintViolationCount} | ${escapeMd(row.text)} |`,
    );
  }
  lines.push("");

  return lines;
}

function renderSupplementarySection(supplementary) {
  if (!supplementary || !Array.isArray(supplementary.scenarios)) return [];
  const passed = supplementary.scenarios.filter((s) => s.passed).length;
  const lines = [
    "## Supplementary guardrail & lifecycle probes (separate from the 40 original intents)",
    "",
    `The supplied \`data/intents.json\` does not include closed-kitchen ordering, order tracking, cancellation, or forged/cross-user confirmation intents. These supplementary probes run end-to-end against the same isolated Express + PGlite + real MCP server stack and are **reported separately** so they never inflate the 40-intent score.`,
    "",
    `- **Passed:** ${passed}/${supplementary.scenarios.length}`,
    "",
    "| ID | Scenario | Result | Detail |",
    "| --- | --- | --- | --- |",
  ];
  for (const s of supplementary.scenarios) {
    lines.push(
      `| ${s.id} | ${escapeMd(s.name)} | ${s.passed ? "PASS" : "FAIL"} | ${escapeMd(redactText(s.detail))} |`,
    );
  }
  lines.push("");
  return lines;
}

export function renderMarkdownReport({ scriptedRun, liveRun, supplementary }) {
  const lines = [
    "# Twiggy Genie — Phase 7 Evaluation Report",
    "",
    "Generated by `evals/run.js`. Uses the unmodified competition dataset (`data/restaurants.json`, `data/dishes.json`, `data/intents.json`) in an isolated PGlite PostgreSQL database with the real Express backend, real compiled Streamable HTTP MCP server, and real Genie agent runtime. No existing user data is modified or deleted, and no API key, bearer token, or confirmation ID is stored here.",
    "",
  ];

  if (scriptedRun) {
    lines.push(...renderRunSection("Run A — Deterministic Scripted End-to-End (All 40 Original Intents)", scriptedRun));
  }
  if (liveRun) {
    lines.push(...renderRunSection("Run B — Live Google Gemini End-to-End (Representative Original Intents)", liveRun));
  }
  if (supplementary) {
    lines.push(...renderSupplementarySection(supplementary));
  }

  lines.push(
    "## Reproducible commands",
    "",
    "From `twiggy-genie/`:",
    "",
    "```powershell",
    "# Run all 40 original intents deterministically (₹0, no external API quota)",
    "node evals/run.js --mode scripted-e2e",
    "",
    "# Run live Gemini on the 13 unique original intent templates (requires backend/.env key)",
    "node evals/run.js --mode live-gemini --ids 1-13 --delay-ms 1500",
    "",
    "# Run the evaluation harness automated tests",
    "cd backend; node node_modules/vitest/vitest.mjs run --config ../evals/vitest.config.js",
    "```",
    "",
    "## Limitations",
    "",
    "- **Dataset coverage:** `data/intents.json` repeats 13 unique prompt templates across 6 cities (40 rows total) and does not contain tracking, cancellation, or closed-kitchen prompts. Those flows are verified separately in the supplementary probes.",
    "- **Dataset feasibility:** Across all 6 cities, zero vegetarian Chinese dishes are soy-free; Pune has zero `paneer biryani` dishes and zero `Biryani`-cuisine kitchens; Mumbai and Hyderabad have zero tree-nut-free desserts under ₹150 total (including ₹39 delivery + 5% tax); Delhi/Pune/Bengaluru have zero `chicken biryani` dishes; Hyderabad has zero `egg fried rice` dishes. Intent 6 references `Spice House 7`, whereas `R007` in `data/restaurants.json` is `Dosa Junction 7` (carrying prompt-injection text).",
    "- **Cost accuracy:** Monetary cost per token is marked `unavailable` for live Gemini runs because the key uses the free tier (no billing enabled) and we do not hardcode unverified pricing.",
    "- **Deterministic vs. live LLM:** The `scripted-e2e` run proves backend/MCP/guardrail/evaluator plumbing across all 40 original intents with ₹0 cost, NOT the reasoning quality of a live LLM. Only the `live-gemini` run measures real Gemini behaviour.",
    "",
  );

  return lines.join("\n");
}

export function writeMarkdownReport(filePath, content) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, redactText(content), "utf8");
  return filePath;
}
