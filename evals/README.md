# Evals — Phase 7 Evaluation Harness

This directory contains the reproducible **Phase 7 evaluation harness** for Twiggy Genie.
It evaluates the **original unmodified 40 intents** in [`../data/intents.json`](../data/intents.json)
(SHA-256 `9135aee90a94cc974c912253203610d96d07e3c94f9afa4b1b42bd012df0a2bc`) end-to-end against
an isolated Express backend (PGlite PostgreSQL seeded with the unmodified 120 restaurants and
3,000 dishes), the real compiled Streamable HTTP MCP server (`mcp-server/dist/index.js`), and
the real Genie agent runtime (`backend/src/agent/runtime.js`).

## Design choices

- **Zero backend auth backdoors:** Instead of adding a special `POST /api/eval/token` route
  (mentioned in the old Phase 2 placeholder note), the harness creates disposable per-intent
  accounts via the standard `POST /api/auth/signup` endpoint inside an isolated PGlite test
  database. Existing user data in local PostgreSQL is never touched or deleted.
- **No Phase 1–6 source changes:** The harness imports existing runtime modules directly and
  never weakens or bypasses guardrails.
- **Two clearly distinguished execution modes:**
  1. `scripted-e2e` — deterministic policy-driven `LanguageModelV3` (`eval-deterministic-v1`)
     executing **all 40 original intents** end-to-end through real MCP HTTP calls and real
     backend guardrails at ₹0 cost.
  2. `live-gemini` — real configured Google Gemini (`gemini-3.5-flash-lite` via `backend/.env`)
     with token-usage metering and honest cost reporting (`unavailable` monetary cost; free-tier
     API key with no billing enabled).
- **Separate supplementary probes:** `data/intents.json` does not include closed-kitchen
  ordering, tracking, cancellation, or forged/cross-user confirmation intents. Those checks run
  separately (`S1`–`S6`) and are never merged into the 40-intent score.

## Files

- `run.js` — CLI runner (`--mode scripted-e2e | live-gemini | both`, `--ids`, `--limit`, `--delay-ms`, `--skip-supplementary`)
- `src/intents.js` — loads and verifies `data/intents.json` SHA-256 and count (40)
- `src/scriptedModel.js` — deterministic policy-driven `LanguageModelV3` (NOT live LLM)
- `src/usageMeter.js` — wraps a real `LanguageModelV3` to capture actual token usage
- `src/sse.js` — parses AI SDK UI-message SSE streams
- `src/evaluator.js` — checks both assistant reply and real DB/cart/preview/order state
- `src/metrics.js` — computes task success rate, constraint violations, tool calls, latency, token usage, and cost
- `src/supplementary.js` — separate lifecycle and guardrail probes (`S1`–`S6`)
- `src/redaction.js` — redacts API keys, bearer tokens, and confirmation IDs from outputs
- `src/report.js` — writes machine-readable JSON under `results/` and readable `REPORT.md`
- `tests/evalHarness.test.js` — Vitest unit and E2E smoke tests

## Reproducible commands

From `twiggy-genie/`:

```powershell
# All 40 original intents deterministically (₹0, no external API quota)
node evals/run.js --mode scripted-e2e

# Live Gemini on the 13 unique original intent templates (uses backend/.env key)
node evals/run.js --mode live-gemini --ids 1-13 --delay-ms 1500

# Evaluation harness automated tests
cd backend; node node_modules/vitest/vitest.mjs run --config ../evals/vitest.config.js
```

## Outputs

- `results/scripted-e2e-latest.json` — raw machine-readable results for Run A
- `results/live-gemini-latest.json` — raw machine-readable results for Run B (when executed)
- `REPORT.md` — combined human-readable report
