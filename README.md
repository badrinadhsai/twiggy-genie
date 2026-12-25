# Twiggy Genie

**Good food begins with a conversation.**

Twiggy Genie is a premium food-ordering assistant built as a free / open-source-only project.
The repository now contains **Phase 8 — live deployment** on top of **Phase 7 — evaluation**,
**Phase 6 — complete guardrail implementation and validation**, and **Phase 5 — the AI Genie agent**: a streaming LLM agent in the backend (AI SDK +
official `@ai-sdk/mcp` client) that acts only through the Phase 4 remote MCP server's eight
authenticated commerce tools, with a server-held confirmation workflow and a live streaming
`/genie` page in the React frontend. It builds on **Phase 4 M3** (a genuine,
secure Remote MCP Server over Streamable HTTP) and the **Phase 3** foundation (M1
authentication & profile, M2 commerce API on Express + PostgreSQL, dataset importer,
API-integrated frontend).

> **Current status — Phase 8 live deployment; Phase 6 guardrails implemented; Phase 5 agent live-verified with Google Gemini:**
> The frontend, backend and MCP server are deployed and reachable at the live URLs below.
> `GET /api/genie/status` reports `{"configured":true,"provider":"google","model":"gemini-3.5-flash-lite"}`
> when a free-tier key is configured in the backend environment. The provider key lives only
> in `backend/.env` (the template stays empty) and is never returned by any endpoint. Real Gemini
> inference, SSE streaming, live MCP tool calls, DB-backed cart updates, a redacted preview,
> explicit confirmation (including the above-₹2,000 approval checkbox) and order placement were
> exercised end-to-end through `POST /api/genie/chat`, `POST /api/genie/confirm`, and the
> `/genie` page on desktop and mobile. The previous `gemini-2.5-flash` default was retired for
> new Google API keys (HTTP 404), so the project default is now `gemini-3.5-flash-lite`.
> **149/149** backend tests (9 files), **187/187** frontend tests (15 files), **48/48** MCP
> tests (3 files), **11/11** evaluation-harness tests (1 file), production builds (frontend
> `vite build` exit 0; MCP `tsc` exit 0) and live desktop/mobile browser checks pass. Phase 6
> guardrails are verified with automated backend, MCP and real MCP + backend integration tests.
> Test orders created during live verification: `TG-MY2GBXER-0879EE` (₹282, cancelled) and
> `TG-MY2GRVEG-6693D9` (₹3,003, placed after explicit approval). With no key configured,
> the UI still shows the honest setup banner and disables the composer — no fake replies.
> See [Live deployment](#live-deployment) and [Verification performed for Phase 5](#verification-performed-for-phase-5).

---

## Live deployment

- Frontend (Cloudflare Pages): https://twiggy-genie-4z8.pages.dev
- Backend (Render): https://twiggy-genie-backend-8h2c.onrender.com
- MCP endpoint (Render): https://twiggy-genie-mcp-0wro.onrender.com/mcp
- MCP health: https://twiggy-genie-mcp-0wro.onrender.com/health
- Backend health: https://twiggy-genie-backend-8h2c.onrender.com/api/health
- GitHub: https://github.com/badrinadhsai/twiggy-genie

The MCP endpoint requires `Authorization: Bearer <backend-issued token>` on every request.
Commerce remains simulated: no real payment, kitchen or delivery partner is involved.

---

## What is in Phase 5 (AI Genie agent)

| Area | Status | Summary |
| --- | --- | --- |
| Agent runtime | Implemented | `backend/src/agent/`: `runtime.js`, `provider.js`, `mcp.js`, `tools.js`, `prompt.js`, `conversationStore.js` using `ai@7.1.20` + `@ai-sdk/mcp@2.0.122` (plus `@ai-sdk/google`, `@ai-sdk/groq`, `@ai-sdk/openai-compatible`). All commerce reads/writes go through the authenticated MCP server — no direct service/SQL access from the agent. |
| Provider support (free tier) | Implemented | `google` (default `gemini-3.5-flash-lite`; `gemini-2.5-flash` is retired for new Google keys and returns 404), `groq` (default `llama-3.3-70b-versatile`), `openrouter` (base `https://openrouter.ai/api/v1`, `AI_MODEL_ID` required), `openai-compatible` (base URL + model required). Key lives only in `backend/.env`; `GET /api/genie/status` returns only `{configured, provider, model}`. Unconfigured: chat → 503 `AI_NOT_CONFIGURED`; UI disables the composer and shows an honest banner. |
| Agent tools & redaction | Implemented | The model gets exactly seven MCP tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `track_order`, `cancel_order`. **`place_order` is never exposed to the model.** All eight tools are still verified on the MCP session at connect time. `preview_order`'s `confirmationId` and `cartSignature` are stripped before the model/browser see anything; a successful `add_to_cart` invalidates any pending preview. |
| Confirmation workflow | Implemented | `POST /api/genie/confirm` (auth + zod) takes only `{conversationId, approvedOverLimit?}` — never a confirmation ID. Pending previews live in a server-side in-memory store keyed by `(userId, conversationId)` (TTL/LRU, single process) with an atomic state machine (`pending → placing → placed/failed`, plus `expired`/`invalidated`). Confirm checks the pending record and a **fresh MCP `view_cart` signature**, then calls MCP `place_order` with the server-held ID. Over ₹2,000 requires explicit approval (`approvedOverLimit: true` + UI checkbox). Duplicate confirm → 409 `ORDER_ALREADY_PLACED` with the placed order and no second MCP call. |
| Streaming protocol | Implemented | `POST /api/genie/chat` returns an AI SDK UI-message SSE stream (`start`, `start-step`, `tool-input-available`, `tool-output-available`/`tool-output-error`, `data-preview`, `data-preview-invalidated`, `text-start`/`text-delta`/`text-end`, `finish-step`, `error`, `finish`). Safe fixed error messages; no keys, tokens, stack traces or confirmation IDs leak. One MCP session per request, closed on finish/error/abort. |
| Multi-turn conversation | Implemented | Browser re-sends bounded plain-text history each turn (`AI_MAX_HISTORY_MESSAGES` default 16, `AI_MAX_MESSAGE_CHARS` default 2000); the server sanitises it (plain user/assistant text only, merged/bounded, must end with a user message) and injects server profile + pending-preview state into the system prompt. Thread persisted per signed-in user in `sessionStorage`. |
| Genie frontend | Implemented | `/genie` requires sign-in; SSE parsed in `genieStream.js` + `useGenie.js`; streamed bubbles, typing indicator, `ToolActivity` panel, redacted `PreviewCard` with "Confirm & place order" + over-limit approval checkbox, `PlacedCard`, error notices, `LiveCartSummary` refreshed via `CartContext.refreshCart`, profile snapshot, suggestion chips, `?q=` auto-send once, new chat. |
| Tests | Passing | Backend **149 tests / 9 files** (incl. 24 Genie routes, 45 agent unit/runtime, 5 real MCP integration, 23 Phase 6 guardrails), frontend **187 tests / 15 files** (incl. 12 Genie UI tests; `setup.js` polyfills `ReadableStream` for jsdom; test data uses seeded dish `D1472`), MCP **48 tests / 3 files** (30 MCP server unit, 4 commerce client unit, 14 live integration), evaluation harness **11 tests / 1 file**. |
| Builds | Passing | Frontend `vite build` exit 0 (2,771 modules, built in ~1 s — latest run 0.86 s; entry JS 623.15 kB / gzip 187.33 kB, CSS 97.34 kB / gzip 18.48 kB; only the non-fatal >500 kB chunk warning). MCP `tsc -p tsconfig.json --noEmit` and `tsc -p tsconfig.json` exit 0 (40 files in `dist/`). |
| Live route checks | Passed | Backend running as the single listener on `127.0.0.1:4000` and Vite on 5173: `/api/health` 200 `database:"ok"`; `/api/genie/status` 200 `{"configured":true,"provider":"google","model":"gemini-3.5-flash-lite"}` directly and via the Vite proxy; unauthenticated chat/confirm → 401 `UNAUTHORIZED`; authenticated chat → 200 `text/event-stream`. Unconfigured behaviour (503 `AI_NOT_CONFIGURED`), confirm-without-preview (409 `PREVIEW_REQUIRED`), duplicate confirm (409 `ORDER_ALREADY_PLACED`) and validation errors remain covered by automated tests. |
| Browser verification | Passed (live stack, real Gemini + MCP) | Playwright headless Chromium, 1440×900 desktop + 390×844 mobile, signed-in disposable account, **no interception** of Genie endpoints. 0 console/page errors, 0 failed requests, no horizontal overflow. Desktop: streamed error-handling turn (`cancel_order` failed with real `INVALID_STATE`, assistant explained gracefully), search (`search_restaurants`, 20 results, streamed text), `view_cart` + `preview_order` redacted preview for 10 × Schezwan Fried Rice at Royal Co 19 (₹3,003, approval required), live cart panel updated to 10 items, **no order created while the preview was pending**, approval checkbox unchecked kept "Confirm & place order" disabled, ticking enabled it, explicit click placed `TG-MY2GRVEG-6693D9` (₹3,003) and emptied the live cart. Mobile: signed-in `/genie`, `view_cart` (`view_cart` trace + live cart), `preview_order`, preview card and approval checkbox gating (disabled → enabled → disabled without clicking confirm; no mobile order), post-confirm reload shows the empty cart. Earlier pre-key checks (25/25, unconfigured live state + intercepted Genie UI flow) remain valid for the no-key and UI-unit scenarios. |
| Real LLM inference | **Verified live** | Genuine Google Gemini (`gemini-3.5-flash-lite`) inference through `POST /api/genie/chat` returned HTTP 200 SSE with streamed text deltas and real MCP tool calls on every turn, both via the CLI live conversation (7 turns: search, menu, add, view cart, preview, track, cancel) and via the browser run above. Real provider error handling was observed too: the retired `gemini-2.5-flash` produced an upstream 404 surfaced as the safe message `The AI provider request failed (HTTP 404). Check the provider key, quota and model, then try again.` No billing was enabled. |
| Documentation | Updated | Root `README.md`, `ARCHITECTURE.md`, `backend/README.md`, `mcp-server/README.md` (scope notes), `backend/.env.example` (single sanitized backend template). No real secrets. |

## What is in Phase 6 (complete guardrail implementation)

**Status: implemented and verified with automated backend, MCP and integration tests.** All
existing Phase 1–5 behaviour and the dataset are preserved: 120 restaurants, 3,000 dishes and
40 intents unchanged; eight MCP tools, original IDs, schema and routes unchanged; no deploy,
no billing, no paid services.

| Guardrail | Where enforced | How tested |
| --- | --- | --- |
| Allergen protection | `backend/src/utils/guardrails.js` + `allergens.js` (`assertDishAllowedForProfile`, `assessDishAllergens`) on add, quantity change and again at preview/placement inside `cartService.js` / `orderService.js`; MCP delegates and returns the error unchanged. Missing, non-array or unrecognised dish allergen data fails closed (`ALLERGEN_RESTRICTION`, `reason: "uncertain_dish_allergen_data"`); an unrecognised saved profile allergen also fails closed (`reason: "unknown_profile_allergen"`). | `tests/cart.test.js`, `tests/orders.test.js`, `tests/phase6Guardrails.test.js` (all 7 allergen keys blocked + safe dish allowed, malformed DB row fails closed, profile corruption fails closed, profile-change revalidation on quantity change), `tests/genieLiveMcp.test.js` (real MCP calls), `mcp-server` unit/integration tests. |
| Dietary protection | `guardrails.js` `dietAllowsDish` / `assertDishAllowedForProfile` uses only dataset `veg_type` and `jain_friendly` fields and the active DB profile. Checked on add, quantity change, preview and placement (`DIET_RESTRICTION`). The model has no profile tool; `agent/tools.js` rejects model-supplied `diet`, `allergens`, `profile`, `budget`, `role` fields (`PROFILE_CHANGE_NOT_ALLOWED`), and profile edits are possible only through authenticated `PUT /api/profile` with strict zod validation. | `tests/cart.test.js`, `tests/orders.test.js`, `tests/phase6Guardrails.test.js` (veg, jain, nonveg, profile change at cart/preview/placement), `tests/genieAgent.test.js` (prompt flattening, tool wrapper rejection), `tests/genieRoutes.test.js` (chat cannot change profile), `tests/genieLiveMcp.test.js` (real MCP + scripted model injection attempt rejected by real backend), MCP strict-schema tests. |
| Budget protection | `utils/pricing.js` + `orderService.js` recompute subtotal, delivery fee (₹39 below ₹499, free at ≥ ₹499), 5% rounded tax and total from DB prices; client totals/prices are rejected by strict schemas. Totals > ₹2,000 need `approvedOverLimit: true`; approval is bound to the authenticated user and exact cart snapshot and checked inside the placement transaction. | `tests/orders.test.js`, `tests/phase6Guardrails.test.js` (real dataset carts at ₹1,999, exactly ₹2,000 and ₹2,001; forged totals rejected; cross-user, changed-cart, expired and reused approved confirmations rejected), `tests/genieRoutes.test.js`, `mcp-server` unit test (₹2,205) and live integration test (₹1,999 / ₹2,000 / ₹2,001 via real MCP + real PostgreSQL). |
| Prompt-injection protection | System prompt rules 11–13 (`agent/prompt.js`) declare tool text untrusted data; tool results are passed as tool data only; search never searches descriptions; profile prompt fields are flattened to single lines; `sanitizeChatHistory` drops system/tool parts. `agent/tools.js` rejects identity/profile/confirmation input from the model and never exposes `place_order`. | `tests/catalog.test.js` (descriptions never searched), `tests/phase6Guardrails.test.js` (original dataset R023/R041/R058/R096/R111/R118 adversarial descriptions inert; synthetic adversarial record added only to an isolated PGlite test database never searchable), `tests/genieAgent.test.js` (synthetic tool-data injections cannot change rules/profile/tools/secrets), `tests/genieLiveMcp.test.js` (adversarial R023 text in live agent + real MCP), `tests/genieRoutes.test.js` (secrets never streamed or logged). |
| Closed restaurant protection | `cartService.js` checks `restaurants.is_open` from the database on add, quantity change and `loadValidatedCart`, which runs again on preview and placement (`RESTAURANT_CLOSED`). A previously returned frontend status is never trusted. | `tests/cart.test.js`, `tests/orders.test.js`, `tests/phase6Guardrails.test.js` (open → closed → update/preview rejected → reopen/preview → close before placement rejected → reopen/placement succeeds), `tests/genieLiveMcp.test.js` (closed dataset kitchen R013 via real MCP), `mcp-server` integration test. |
| Order abuse protection | `orderService.js` confirmation checks (user id, single use under `FOR UPDATE`, expiry, cart signature, quoted total, over-limit approval), `conversationStore.js` per-user state machine, and the confirm route accepts only `{conversationId, approvedOverLimit?}`. `place_order` is excluded from `AGENT_TOOL_NAMES`; the tool wrapper rejects confirmation fields (`CONFIRMATION_NOT_ALLOWED`). | `tests/orders.test.js`, `tests/phase6Guardrails.test.js` (forged IDs incl. SQL-like strings, cross-user same-cart confirmation, modified cart, expired, reused, missing confirmation), `tests/genieRoutes.test.js` + `tests/genieAgent.test.js` (model direct `place_order` attempt rejected as `tool-input-error` without any MCP call), `tests/genieLiveMcp.test.js` (forged, cross-user, reused, modified-cart, expired, cross-user tracking/cancellation via real MCP), `mcp-server` unit strict-schema tests. |

---

## What is in Phase 4 (M3 — MCP server)

| Area | Status | Summary |
| --- | --- | --- |
| Remote MCP server | Implemented | Separate TypeScript ESM package `mcp-server/` using `@modelcontextprotocol/sdk@1.32.3` (exact pin), `express@5.3.0`, `zod@4.6.7`. Streamable HTTP endpoint at `/mcp` (default `http://127.0.0.1:5001/mcp`), stateful sessions bound to their authenticated user, idle expiry, POST/GET/DELETE, SSE stream, `/health`. |
| Authentication | Implemented | Every `/mcp` request (initialize, tools/list, tools/call, GET, DELETE) requires `Authorization: Bearer <token>`, validated on every request via the existing backend `GET /api/auth/me` (SHA-256 hash lookup, revocation + expiry). Missing/invalid/expired/revoked → 401 `invalid_token` + `WWW-Authenticate`; backend unreachable → 503 fail-closed. User identity comes only from the token; no tool accepts `userId`. Tokens are never stored on sessions or logged. |
| Eight MCP tools | Implemented | Exactly `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order` with strict zod input schemas, typed results (`content` JSON + `structuredContent`), safe structured errors and tool annotations. |
| Backend integration | Implemented | `HttpCommerceApi` calls the existing Commerce API over HTTP with the caller's bearer token and a fixed `MCP_BACKEND_URL`. The MCP server never connects to PostgreSQL and never duplicates pricing, guardrails, confirmations, order placement or cancellation logic. |
| Confirmation & safety | Implemented | Preview → confirmation → placement is reused unchanged: single-use, expiring, user-bound, cart-snapshot-bound `confirmationId`; totals above ₹2,000 require explicit `approvedOverLimit: true`; the server never auto-approves or auto-places. The Phase 5 agent uses these tools as a client (seven exposed to the model; `place_order` only from the user-confirmed route). |
| Tests | Passing | MCP **48 tests / 3 files**: 34 unit (30 MCP server + 4 commerce client) and 14 live integration tests spawning real backend processes + using real PostgreSQL (Phase 6 added strict profile/confirmation tampering arguments and the ₹2,000 boundary over real MCP). |
| Inspector verification (Phase 4) | Passed | Official `@modelcontextprotocol/inspector@2.20.0` CLI: **12/12 checks** passed in one clean run against the running backend + rebuilt MCP server (tools/list, all eight tools end-to-end, `CONFIRMATION_USED` reuse rejection, missing/invalid token rejection). |
| Builds | Passing | MCP type-check and production build (`tsc`) exit 0 (40 files in `dist/`). |

## What is in Phase 3 (M1 + M2 — unchanged foundation)

| Area | Status | Summary |
| --- | --- | --- |
| M1 — Auth & profile | Implemented | Signup, login, logout, `/auth/me`, profile get/update; scrypt password hashing; 32-byte bearer tokens stored only as SHA-256 hashes with TTL; profile fields name, address, city, diet (`veg`/`nonveg`/`jain`), allergens, budget; per-user isolation. |
| M2 — Restaurants & menu | Implemented | PostgreSQL-backed search, filters (city, cuisine, veg-friendly, price band, min rating, open/closed), sorting, pagination, details/slug, full menu, dish info, `/api/catalog` snapshot. Dataset descriptions are inert text (never searched/executed). |
| M2 — Cart | Implemented | Authenticated, server-persisted cart per user; add/update/remove/clear; prices always read from DB; one-kitchen cart with explicit replace; diet, allergen and closed-kitchen guardrails enforced on every add. |
| M2 — Orders & checkout | Implemented | Server preview (items, restaurant, ETA, totals, `approvalRequired`), one-time expiring `confirmationId` bound to user + cart snapshot + total; transactional placement consuming the confirmation; clear only on success; order list/detail; cancel; status history. |
| M2 — Guardrails | Implemented server-side | Veg users blocked from non-veg/egg; Jain users only explicit `jain_friendly` + veg dishes (never inferred from names); allergen rejection on add and before placement; total > ₹2,000 requires renewed explicit approval; closed restaurants blocked; untrusted descriptions treated as text. |
| Order status simulator | Implemented | `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`; stored status history with timestamps; advance one valid step at a time; cancel only `PLACED`/`ACCEPTED`; invalid transitions rejected; clearly labelled simulated tracking (no real rider). |
| PostgreSQL schema & importer | Implemented | Migration `001_init.sql` with 11 domain tables + `schema_migrations`, keys/indexes/checks/unique constraints; validated, repeatable, transactional importer for 120 restaurants and 3,000 dishes with inserted/updated/rejected report and FK verification. |
| Frontend integration | Implemented | API service layer + `VITE_API_BASE_URL`, Vite `/api` proxy, catalogue hydration from the API (no runtime bundled dataset imports), real auth/profile/cart/checkout/tracking pages, loading/error/empty states, preserved routes and design. `/genie` is now the Phase 5 streaming agent page (the old deterministic `genieEngine` remains only for unit/intent tests). |
| Phase 3 verification | Passed | Backend 52 tests at the time, frontend 179 tests at the time, live API + direct-PostgreSQL 46/46 checks, browser 34/34 checks (Chromium, desktop + mobile); see [Phase 3 verification](#phase-3-verification-performed-earlier-still-valid). |

### Routes (unchanged)

`/` · `/restaurants` · `/restaurants/:slug` · `/genie` (optional `?q=`) · `/checkout` ·
`/track` (optional `?order=`) · `/login` · `/signup` · `/profile` · `*` (404)

Auth-gated UI: profile, cart, checkout, tracking and Genie require a signed-in API session;
guests see clear sign-in prompts. Signed-in users without a configured AI provider see an
honest setup banner and a disabled composer on `/genie` — no simulated or fake replies.

---

## Architecture at a glance

```text
Browser (React 19 + Vite + Tailwind)              MCP client / Official MCP Inspector
   │  fetch /api/*  (Bearer token)                   │  Streamable HTTP /mcp
   │  + POST /api/genie/chat (SSE stream)            │  Authorization: Bearer <token>
   ▼                                                  ▼
Express 5 API  ◄──── HTTP /api/* (bearer token forwarded) ────  MCP Server (TypeScript, SDK 1.32.3)
(helmet, CORS, zod, rate limit, error handler)                  · per-request auth via GET /api/auth/me
   │  routes → controllers → services → SQL                      · user-bound in-memory sessions
   │  /api/genie/* → src/agent/ runtime ── @ai-sdk/mcp ──►       · exactly 8 tools (strict zod schemas)
   │      · AI SDK streamText → 7 tools for the model           · HttpCommerceApi → fixed backend URL
   │      · server-held confirmation + state machine            · no DB driver, no business logic
   ▼
PostgreSQL  (users, profiles, sessions, restaurants,
              dishes, carts, cart_items, order_confirmations,
              orders, order_items, order_status_history)
```

- **Backend:** `backend/` — modular Express 5 + `pg` + `zod` + `helmet` + `cors` +
  `express-rate-limit`; the **source of truth** for every rule. The Phase 5 agent runtime
  lives in `backend/src/agent/`. See [`backend/README.md`](./backend/README.md) for setup,
  schema, endpoints, env vars and tests.
- **MCP server:** `mcp-server/` — separate TypeScript ESM package; see
  [`mcp-server/README.md`](./mcp-server/README.md) for architecture, env vars, transport
  details, full tool/error reference, client config and Inspector commands.
- **Tests:** `@electric-sql/pglite` (PostgreSQL WASM) is a **test-only** in-memory adapter
  for most backend tests; the server and setup scripts always use real PostgreSQL via
  `DATABASE_URL`. The MCP integration tests and `backend/tests/genieLiveMcp.test.js` use real
  backend processes against real PostgreSQL and the genuine official SDK client / compiled MCP
  server. Agent tests use scripted/delegating AI SDK model doubles (no provider network calls).
- **Frontend:** `frontend/` — `src/services/api.js` is the single API layer;
  `CatalogProvider` hydrates a mutable catalogue store from `GET /api/catalog` (starts empty,
  no runtime dataset fallback); `AuthProvider` and `CartProvider` are API-backed. `/genie` uses
  `services/genieStream.js`, `hooks/useGenie.js` and `components/genie/{ToolActivity,ChatCards,LiveCartPanel}.jsx`.
  Static files under `src/data/` are retained for dataset integrity and legacy `genieEngine`
  unit tests only and are not imported by runtime pages or components. See
  [`ARCHITECTURE.md`](./ARCHITECTURE.md).

Billing rules (server-authoritative): delivery fee ₹39, free at subtotal ≥ ₹499; 5% tax
rounded to the rupee; total = subtotal + delivery + tax; totals strictly above ₹2,000 require
explicit approval at placement (₹2,000 exactly does not).

ETA = preparation time (longest dish `prep_minutes`) + travel time (Haversine distance from
the restaurant's dataset coordinates to the customer's shared location at an assumed 20 km/h,
no live traffic). Without a shared location the API reports prep time and asks for an
address; it never invents a location.

---

## AI Genie agent at a glance

### Endpoints

| Method | Endpoint | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/api/genie/status` | — | Public non-secret provider status `{ configured, provider, model }`. Current machine: `{"configured":true,"provider":"google","model":"gemini-3.5-flash-lite"}`. Never returns the key. |
| POST | `/api/genie/chat` | Bearer | `{ conversationId?, messages }` → AI SDK UI-message SSE stream. 503 `AI_NOT_CONFIGURED` without a key/model; 503 `MCP_UNAVAILABLE` / `MCP_TOOLS_MISMATCH` when the MCP server cannot be verified; 400 `VALIDATION_ERROR` for empty/invalid history. |
| POST | `/api/genie/confirm` | Bearer | `{ conversationId, approvedOverLimit? }` → `{ order, notice }`. Explicit user confirmation; never accepts a confirmation ID from the browser. |

### How a turn works

1. The browser posts the user's message plus bounded plain-text history (from
   `sessionStorage`) and a `conversationId` (`conv-<uuid>`, pattern-validated) to
   `/api/genie/chat` with the bearer token.
2. The backend validates the request, checks the provider is configured, opens **one**
   authenticated MCP session with the caller's bearer token, lists tools and verifies all
   eight mandatory tools exist.
3. The AI SDK calls the configured provider model with the system prompt (server profile +
   pending-preview state + 15 rules) and **seven** MCP-backed tools. Tool calls are executed
   live on the MCP server; tool traces stream to the browser. `preview_order`'s
   `confirmationId`/`cartSignature` are intercepted and stored server-side, and a redacted
   `data-preview` event is sent to the UI.
4. The browser folds SSE events into chat messages, tool activity rows, the preview card and
   (after cart-touching tools) refreshes the live cart from `GET /api/cart`.
5. Clicking **Confirm & place order** (ticking the approval checkbox first when total >
   ₹2,000) calls `/api/genie/confirm`. The backend atomically claims the pending preview,
   re-reads the cart through MCP `view_cart`, compares `cartSignature`, then calls MCP
   `place_order` with the server-held ID. Success shows the placed-order card and refreshes
   the live cart; a repeat click returns 409 `ORDER_ALREADY_PLACED` with the placed order and
   never places twice.

### Confirmation error codes

`PREVIEW_REQUIRED` (409), `ORDER_ALREADY_PLACED` (409, `details.order`), `CONFIRMATION_IN_PROGRESS`
(409), `PREVIEW_FAILED` (409), `CONFIRMATION_EXPIRED` (409), `PREVIEW_INVALIDATED` (409,
cart changed), `CONFIRMATION_USED` / `CONFIRMATION_INVALID` (409), `APPROVAL_REQUIRED` (422),
`AI_NOT_CONFIGURED` (503), `MCP_UNAVAILABLE` / `MCP_TOOLS_MISMATCH` / `CART_VERIFICATION_FAILED`
/ `PLACEMENT_TIMEOUT` / `PLACEMENT_UNAVAILABLE` (503), `PLACEMENT_FAILED` (502). Errors never
contain keys, tokens, stack traces or confirmation IDs.

### AI provider setup (free tier)

Set variables in `backend/.env` (the only real environment file; copy the single safe template
[`backend/.env.example`](./backend/.env.example) to `backend/.env` on a fresh install) and
restart the backend. **The provider API key is empty in the template and absent from the
repository** — on this machine it is configured only in the gitignored `backend/.env`; on a
fresh installation enter a newly generated key directly in that file, never in a template,
doc, chat message or frontend file. The frontend and MCP server need no env files, and Gemini
configuration belongs only in `backend/.env`.

| Provider | `AI_PROVIDER` | Where to get a free key | Default model / required settings |
| --- | --- | --- | --- |
| Google AI Studio (Gemini) | `google` (default if unset) | <https://aistudio.google.com/apikey> | `gemini-3.5-flash-lite` (default; `gemini-2.5-flash` is retired for new keys). |
| Groq | `groq` | <https://console.groq.com/keys> | `llama-3.3-70b-versatile` (default). |
| OpenRouter | `openrouter` | <https://openrouter.ai/keys> | Base URL defaults to `https://openrouter.ai/api/v1`; **`AI_MODEL_ID` is required** (pick a free model id). |
| Any OpenAI-compatible API | `openai-compatible` | provider-specific | **Both** `AI_PROVIDER_BASE_URL` and `AI_MODEL_ID` are required. |

```dotenv
# backend/.env (example — replace with your own key, never commit it)
AI_PROVIDER=google
AI_PROVIDER_API_KEY=<your-free-tier-key>
# optional:
# AI_MODEL_ID=gemini-3.5-flash-lite
# AI_PROVIDER_BASE_URL=
```

Other optional tuning variables (all clamped in `backend/src/config/env.js`):
`MCP_URL` (default `http://127.0.0.1:5001/mcp`), `MCP_TIMEOUT_MS` (8000), `AI_MAX_STEPS` (8;
the final allowed generation is reserved for a tool-free summary reply and receives no tools),
`AI_MAX_HISTORY_MESSAGES` (16), `AI_MAX_MESSAGE_CHARS` (2000), `AI_STREAM_TIMEOUT_MS` (60000),
`AGENT_CONVERSATION_TTL_MINUTES` (60), `AGENT_MAX_CONVERSATIONS` (500).

Verify without exposing the key:

```powershell
Invoke-RestMethod http://127.0.0.1:4000/api/genie/status
# configured on this machine: @{configured=True; provider=google; model=gemini-3.5-flash-lite}
# unconfigured (no key): @{configured=False; provider=google; model=gemini-3.5-flash-lite}
```

---

## MCP server at a glance

- **SDK / runtime:** `@modelcontextprotocol/sdk@1.32.3` (exact pin), TypeScript 7.1.2, Node 22+,
  Express 5.3.0, zod 4.6.7. Separate package in `mcp-server/`.
- **Endpoint / transport:** Streamable HTTP at `http://127.0.0.1:5001/mcp` (`MCP_PORT`,
  `MCP_PATH` configurable). Stateful sessions created by `initialize` and identified by
  `Mcp-Session-Id`; POST JSON-RPC, GET SSE stream, DELETE to close; 405 for other methods.
  Public `GET /health`. JSON-RPC framing, protocol negotiation and schema validation come from
  the official SDK transport/server — not a fake REST facade.
- **Auth:** `Authorization: Bearer <token>` required on **every** `/mcp` request (initialize,
  tools/list, tools/call, GET, DELETE). The token is validated per request by the existing
  backend `GET /api/auth/me` (hash lookup, not revoked, not expired). `401 {error:"invalid_token"}`
  + `WWW-Authenticate` when rejected; `503 {error:"temporarily_unavailable"}` fail-closed when
  the auth backend is unavailable. Identity comes only from the token; strict schemas reject
  a forged `userId`. Tokens are never stored on sessions or written to logs.
- **Session ownership:** sessions are bound to the authenticated user id. Another user
  presenting the session id on POST/GET/DELETE gets `403` (JSON-RPC `-32003`); unknown/expired
  sessions get `404`; missing session ids on non-initialize requests get `400`.
- **Eight tools:** `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`,
  `preview_order`, `place_order`, `track_order`, `cancel_order`. Full parameter schemas and
  result shapes are in [`mcp-server/README.md`](./mcp-server/README.md#7-the-eight-tools).

| Tool | Purpose | Backend call | Exposed to Genie LLM? |
| --- | --- | --- | --- |
| `search_restaurants` | Search/filter/sort/paginate kitchens (never searches descriptions) | `GET /api/restaurants` | Yes |
| `get_menu` | Restaurant identity + real menu dishes (filters: vegType, jainFriendly, price range) | `GET /api/restaurants/:idOrSlug/menu` | Yes |
| `add_to_cart` | Add dish (quantity 1–20) to the user's cart; backend enforces all guardrails | `POST /api/cart/items` | Yes |
| `view_cart` | Read the user's server-authoritative cart and totals | `GET /api/cart` | Yes |
| `preview_order` | Itemised preview, ETA, totals, approval flag and one-time `confirmationId` — never places | `POST /api/orders/preview` | Yes (ID redacted) |
| `place_order` | Place only with a valid `confirmationId` after explicit user confirmation; `approvedOverLimit: true` required above ₹2,000 | `POST /api/orders` | **No** — only `/api/genie/confirm` |
| `track_order` | Order status, items, totals and simulator-labelled history for the owning user | `GET /api/orders/:id` | Yes |
| `cancel_order` | Cancel only while `PLACED`/`ACCEPTED`; ownership enforced | `POST /api/orders/:id/cancel` | Yes |

- **Errors:** tool failures are `isError: true` with JSON
  `{ error: { code, message, details?, status? } }`. Backend domain errors keep their code
  and status (`RESTAURANT_NOT_FOUND`, `DISH_NOT_FOUND`, `ORDER_NOT_FOUND`, `RESTAURANT_CLOSED`,
  `CART_RESTAURANT_CONFLICT`, `INVALID_CONFIRMATION`, `CONFIRMATION_EXPIRED`,
  `CONFIRMATION_USED`, `CONFIRMATION_CART_CHANGED`, `INVALID_STATE`, `DIET_RESTRICTION`,
  `ALLERGEN_RESTRICTION`, `QUANTITY_LIMIT`, `CART_EMPTY`, `APPROVAL_REQUIRED`,
  `VALIDATION_ERROR`); backend 5xx/timeouts/network become `BACKEND_UNAVAILABLE`; unexpected
  errors become a generic `INTERNAL_ERROR`; no stack traces, tokens or secrets are returned.
  Another user's order is reported as `ORDER_NOT_FOUND` (non-disclosing); another user's
  confirmation as `INVALID_CONFIRMATION`.
- **Client config (example):**

  ```json
  {
    "mcpServers": {
      "twiggy-genie": {
        "type": "http",
        "url": "http://127.0.0.1:5001/mcp",
        "headers": { "Authorization": "Bearer <TWIGGY_GENIE_BEARER_TOKEN>" }
      }
    }
  }
  ```

  No real token is stored in the repo. The bearer token is obtained from the backend's
  `POST /api/auth/signup` or `POST /api/auth/login`; the MCP server itself does not issue
  tokens or run OAuth. The Phase 5 backend agent uses the same endpoint via `MCP_URL` and
  forwards each signed-in user's bearer token.

---

## Quick start

### Environment files (read this first)

- **`backend/.env` is the only real environment file.** It holds all backend runtime
  configuration and secrets (`DATABASE_URL`, `AI_PROVIDER_API_KEY`, ...) and must never be
  committed (root `.gitignore` ignores `.env` and `.env.*`).
- **Fresh installation:** copy the single safe template into place from `twiggy-genie\`:
  `Copy-Item backend\.env.example backend\.env` — then fill in local values.
  `backend/.env.example` contains no real credentials; `AI_PROVIDER_API_KEY` is empty.
- **Gemini / AI provider configuration belongs only in `backend/.env`.** Never put API keys
  in frontend files, Vite variables, MCP configuration, templates or docs.
- **No other env files are needed:** there is no root `.env`, and the frontend and MCP server
  use built-in defaults (no `frontend/.env` or `mcp-server/.env` required). Optional
  non-secret overrides are listed in `backend/README.md` and `mcp-server/README.md`.
- **Restart the backend after any change to `backend/.env`:** stop the process listening on
  port 4000 and start it again from `backend/` (`node src/server.js` or `npm start`). The
  backend loads `backend/.env` with `dotenv` from its working directory, so start it from
  that folder.

### 1. Backend tests (PGlite for most tests; the live-MCP test needs PostgreSQL)

```powershell
cd twiggy-genie\backend
node node_modules/vitest/vitest.mjs run     # or: npm test
```

Verified: **9 files, 149 tests passed, 0 failed** — `system` 8, `catalog` 13, `auth` 9,
`cart` 9, `orders` 13, `phase6Guardrails` 23, `genieRoutes` 24, `genieAgent` 45,
`genieLiveMcp` 5. No AI key is needed; model behaviour is driven by scripted/delegating test
models.

### 2. Frontend tests and build

```powershell
cd twiggy-genie\frontend
node node_modules/vitest/vitest.mjs run     # or: npm test
node node_modules/vite/bin/vite.js build    # or: npm run build
```

Verified: **15 files, 187 tests passed, 0 failed** (including `app.genie.test.jsx` 12/12);
build succeeded (2,771 modules, built in ~1 s — latest run
1.03 s; entry JS 623.15 kB / gzip 187.33 kB, CSS 97.34 kB / gzip 18.48 kB; the only warning
is the non-fatal Vite >500 kB chunk notice).

### 3. MCP server tests (spawn real backends + use real PostgreSQL)

```powershell
cd twiggy-genie\mcp-server
node node_modules/vitest/vitest.mjs run                  # 3 files, 48 tests
# subsets: tests/unit (34) · tests/integration (14)
```

Verified: **48 passed / 0 failed**. The 14 integration tests expect the local PostgreSQL
server to be running with the existing `backend/.env` (they spawn fresh temporary backend
instances on ephemeral ports). Build: `node node_modules/typescript/bin/tsc -p tsconfig.json`
(exit 0, 40 files in `dist/`).

### 4. Run the full stack (real PostgreSQL 17.12)

PostgreSQL 17.12 is installed on this machine from the official EDB Windows x64 binaries zip
(SHA-256 verified), running in **user mode** (no admin required) at:

- Binaries: `%LOCALAPPDATA%\Programs\PostgreSQL\17\pgsql`
- Cluster: `%LOCALAPPDATA%\PostgreSQL\17\data`, listening on `127.0.0.1:5432`
- Log: `%LOCALAPPDATA%\PostgreSQL\17\postgres.log`
- Role `twiggy`, database `twiggy_genie` owned by `twiggy`; `backend/.env` (gitignored) holds
  the generated local password in `DATABASE_URL`. Migrations are applied and the dataset is
  imported (120 restaurants, 3,000 dishes).

If the user-mode server is not running, start it without `-Wait` and without piping `pg_ctl`
output (piping can hang a capturing shell):

```powershell
$pgBin  = "$env:LOCALAPPDATA\Programs\PostgreSQL\17\pgsql\bin"
$pgData = "$env:LOCALAPPDATA\PostgreSQL\17\data"
Start-Process "$pgBin\pg_ctl.exe" -ArgumentList @("start","-D",$pgData,"-l","$env:LOCALAPPDATA\PostgreSQL\17\postgres.log","-w","-t","30") -WindowStyle Hidden
& "$pgBin\pg_isready.exe" -h 127.0.0.1 -p 5432   # → accepting connections
# graceful stop when finished:
Start-Process "$pgBin\pg_ctl.exe" -ArgumentList @("stop","-D",$pgData,"-m","fast") -WindowStyle Hidden -Wait
```

Then start the backend, MCP server and frontend in separate terminals (in this order). The
backend reads its configuration from `backend/.env` (the only real environment file) using
its working directory, so always start it from `backend/`. The MCP server and frontend need no
env files — their built-in defaults match the stack below.

```powershell
# Backend (terminal 1) — serves /api/* including /api/genie/*
cd twiggy-genie\backend
node src/server.js          # http://127.0.0.1:4000  ·  or: npm start

# MCP server (terminal 2) — build once, then start
cd twiggy-genie\mcp-server
node node_modules/typescript/bin/tsc -p tsconfig.json     # compile src → dist
node dist/index.js          # http://127.0.0.1:5001/mcp  ·  health: /health
# (no env file needed: built-in defaults match the local stack)

# Frontend (terminal 3, proxies /api → 127.0.0.1:4000)
cd twiggy-genie\frontend
node node_modules/vite/bin/vite.js --port 5173 --strictPort   # http://localhost:5173
```

> On this machine Vite binds `localhost` (IPv6); use `http://localhost:5173`, not
> `http://127.0.0.1:5173`.

Health checks: `http://127.0.0.1:4000/api/health` → `database: "ok"`;
`http://127.0.0.1:5001/health` → `status: "ok", transport: "streamable-http", endpoint: "/mcp"`;
`http://127.0.0.1:4000/api/genie/status` → `configured: true` on this machine (provider key set in `backend/.env`); `configured: false` until a provider key is set.
On this restricted machine `npm run db:setup` exited 1 silently, so the database scripts were
run directly: `node scripts/setup-db.js` (apply migrations + import) and
`node scripts/import-dataset.js` (idempotent re-import). Exact clean-machine setup steps for a
machine without PostgreSQL are in [`backend/README.md` §2](./backend/README.md).

### 5. Enable live Genie (free-tier provider key)

Live Genie is already enabled and verified on this machine (`configured: true`, model
`gemini-3.5-flash-lite`). On a fresh installation:

1. Copy `backend/.env.example` to `backend/.env` and enter a newly generated free-tier key
   (see [AI provider setup](#ai-provider-setup-free-tier)): set `AI_PROVIDER_API_KEY=...`
   there. `AI_PROVIDER=google`, `AI_MODEL_ID=gemini-3.5-flash-lite` and
   `AI_PROVIDER_BASE_URL=` are already present in the template; adjust only if you use
   another provider/model (`gemini-2.5-flash` is retired for new Google keys and returns
   HTTP 404). Gemini configuration belongs only in `backend/.env`. Never commit
   `backend/.env`, put the key in a template or frontend file, or share the key.
2. Ensure the MCP server is running at `MCP_URL` (default `http://127.0.0.1:5001/mcp`; no MCP
   env file is required).
3. **Restart the backend** (stop the process on port 4000 and re-run `node src/server.js` from
   `backend/`), then open `http://localhost:5173/genie` signed in. The status line
   should read `AI agent · <provider> <model>` and the composer becomes enabled.
4. If the key/quota/model is wrong, the UI shows a safe error notice (e.g. "The AI provider
   request failed (HTTP 401/429)…") and never invents an answer.

Environment files: **`backend/.env` is the only real environment file** (gitignored; single
safe template: [`backend/.env.example`](./backend/.env.example)). Copy the template to
`backend/.env` for a fresh installation. The frontend and MCP server need no env files —
optional non-secret overrides are documented in [`backend/README.md`](./backend/README.md) and
[`mcp-server/README.md`](./mcp-server/README.md).

The MCP server on this machine was built and started from `mcp-server/` with
`node dist/index.js`; on this sandbox the `npm install` / `npm run` wrappers hit `EPERM` in a
lifecycle step, so packages were installed with
`npm install --ignore-scripts --no-audit --no-fund` and CLIs were run directly with `node
node_modules/...`. The package scripts themselves are standard.

---

## API summary

Base `/api`. Full reference (payloads, error codes, guardrails) in
[`backend/README.md`](./backend/README.md).

- **Health:** `GET /health`
- **M1 Auth:** `POST /auth/signup`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`
- **M1 Profile:** `GET /profile`, `PUT /profile`
- **M2 Catalogue:** `GET /restaurants`, `GET /restaurants/:idOrSlug`,
  `GET /restaurants/:idOrSlug/menu`, `GET /dishes`, `GET /dishes/:id`, `GET /catalog`
- **M2 Cart:** `GET /cart`, `POST /cart/items`, `PATCH /cart/items/:itemId`,
  `DELETE /cart/items/:itemId`, `DELETE /cart`
- **M2 Orders:** `POST /orders/preview`, `POST /orders`, `GET /orders`, `GET /orders/:id`,
  `POST /orders/:id/cancel`, `POST /orders/:id/simulate` (clearly labelled simulator)
- **Phase 5 Genie:** `GET /genie/status` (public), `POST /genie/chat` (auth, SSE stream),
  `POST /genie/confirm` (auth; `{conversationId, approvedOverLimit?}` only)

Confirmation flow: `POST /orders/preview` returns a unique `confirmationId` with `expiresAt`
bound to the authenticated user, exact cart snapshot and quoted total. `POST /orders` rejects
missing/unknown/expired/reused/other-user/changed-cart confirmations, requires explicit
approval for totals > ₹2,000, consumes the confirmation transactionally, creates the order +
items + `PLACED` history row and clears the cart only on success. The MCP tools
`preview_order`/`place_order` and the Genie agent reuse this mechanism unchanged; in the
agent flow the confirmation ID never leaves the server store.

---

## Dataset (original competition files, unmodified)

| File | Records | Verified facts |
| --- | ---: | --- |
| `data/restaurants.json` / `.csv` | 120 | `R001`–`R120`; 6 cities × 20; 8 cuisines; 111 open / 9 closed; price bands 29 / 56 / 35; ratings 3.2–4.8 |
| `data/dishes.json` / `.csv` | 3,000 | `D0001`–`D3000`; 25 per restaurant; veg 2,032, non-veg 775, egg 193; Jain-friendly 768; prices ₹92–₹706; prep 10–30 min; 7 allergen keys |
| `data/intents.json` | 40 | IDs 1–40; diet split veg 22, Jain 6, non-veg 12 |

- CSV mirrors equal JSON; duplicate dish names are kept as separate records by ID; 8
  restaurant descriptions contain adversarial prompt-injection text and are preserved as
  inert data only (MCP tool descriptions, `contentNotice` fields and the Genie system prompt
  tell callers/model to treat descriptions strictly as data).
- The dataset files were not modified in Phase 3, 4 or 5. The backend importer reads
  `data/restaurants.json` and `data/dishes.json` directly (path resolved from the module
  location, so it works regardless of CWD). See [`data/README.md`](./data/README.md).

---

## Verification performed for Phase 5

| Check | Result |
| --- | --- |
| Backend automated tests | **149 passed / 0 failed** across 9 files (`node node_modules/vitest/vitest.mjs run` in `backend/`): system 8, catalog 13, auth 9, cart 9, orders 13, `phase6Guardrails.test.js` 23, `genieRoutes.test.js` 24, `genieAgent.test.js` 43, `genieLiveMcp.test.js` 5. |
| Real MCP + backend + runtime integration | `genieLiveMcp.test.js` **5/5 passed**: real PGlite-backed backend app + compiled `mcp-server/dist/index.js` (`startMcpServer`) + `createAgentRuntime` with a delegating scripted model. Verifies all 8 MCP tools discovered/callable, 7 tools exposed to the model (no `place_order`), unauthenticated and invalid-token rejection, per-user isolation, chat SSE with tool events + redacted `data-preview`, confirm → real order `/^TG-/`, duplicate confirm → 409 `ORDER_ALREADY_PLACED`, follow-up `track_order`/`cancel_order`, no `confirmationId`/`cartSignature` leak, multi-turn history; Phase 6 adds real MCP allergen/diet/uncertain-allergen guardrails, ₹1,999/₹2,000/₹2,001 boundary, closed kitchen, forged/cross-user/reused/modified/expired confirmations and an adversarial dataset-description chat turn. |
| Phase 6 guardrail validation | `phase6Guardrails.test.js` **23/23**, plus new Phase 6 cases in `genieRoutes.test.js` (1), `genieAgent.test.js` (4), `genieLiveMcp.test.js` (3), MCP unit (1) and MCP live integration (1). Covers every allergen key, fail-closed uncertain allergen data, all three diets (veg/Jain/nonveg), profile tampering via model input, backend totals ₹1,999 / exactly ₹2,000 / ₹2,001, forged client totals, approval bound to user + cart snapshot, expired/reused/modified confirmations, real dataset adversarial descriptions (R023/R041/R058/R096/R111/R118) and a synthetic adversarial record in an isolated test database, closed-kitchen status changes between cart preview and placement, cross-user cart/order/confirmation isolation, and model attempts to call `place_order` directly. Verified with scripted models and real MCP + real backend/PostgreSQL; no new live Gemini call was made for Phase 6, and no application code, original dataset or project database records were modified outside ordinary test execution. |
| Backend unit/runtime tests | `genieRoutes.test.js` **23/23** and `genieAgent.test.js` **39/39** — provider resolution for google/groq/openrouter/openai-compatible, status honesty/no key leak, auth + zod validation, SSE streaming text/tools/errors, `data-preview`/`data-preview-invalidated`, history sanitisation/bounds, conversation-store TTL/LRU/transitions, confirm state machine/error codes, over-limit approval, duplicate protection, fresh cart verification, MCP tool error mapping, timeout/abort handling, fake-MCP session wrapper checks, step budget (last allowed step receives no tools and tool-free instructions, repeated tool calls capped, model tool calls after the no-tools instruction are rejected without execution, honest fallback text when the final step returns no text). |
| Live backend routes | Backend restarted safely as the single listener on `127.0.0.1:4000` (pid 57128 after loading the model switch); PostgreSQL, MCP (`127.0.0.1:5001`) and Vite (`localhost:5173`) were preserved. `GET /api/health` → 200 `database: "ok"`; `GET /api/genie/status` → 200 `{"configured":true,"provider":"google","model":"gemini-3.5-flash-lite"}` directly on 4000 and through `http://localhost:5173/api/genie/status`; authenticated chat → 200 `text/event-stream`; unauthenticated chat/confirm → 401. Earlier unconfigured route checks (201 signup, 503 `AI_NOT_CONFIGURED`, 409 `PREVIEW_REQUIRED`, 400 `VALIDATION_ERROR`, logout revocation) remain covered by tests. |
| Live CLI conversation (real Gemini + real MCP) | Seven turns on a disposable account, each HTTP 200 SSE with real MCP calls and streamed text: "Find vegetarian restaurants." → `search_restaurants` (20 results; first SSE 529 ms, tool 5,075 ms, first text delta 10,119 ms, 10 deltas, end 10,629 ms); "Show the menu of one restaurant." → `search_restaurants` + `get_menu` (Chaat Hub 1, 15 dishes; 18 deltas, 14,834 ms); "Add a dish to my cart." → `add_to_cart {dishId:"D1472",quantity:1}` → Grill Cafe 59, ₹282 (7 deltas, 6,631 ms) and independent `GET /api/cart` confirmed D1472 ×1; "Show my cart." → `view_cart` (6 deltas, 4,484 ms); "Preview my order." → `preview_order` redacted preview, ₹282, no `confirmationId`/`cartSignature` (7 deltas, 5,095 ms) and `GET /api/orders` remained empty (no auto-order). Explicit `POST /api/genie/confirm` → HTTP 200 order `TG-MY2GBXER-0879EE` (`PLACED`, ₹282); duplicate confirm → 409 `ORDER_ALREADY_PLACED` with the same order; cart emptied. "Track my order …" → `track_order` (PLACED, ~30 min ETA; 9 deltas, 9,160 ms); "Cancel my order …" → `cancel_order` → `CANCELLED` (5 deltas, 9,295 ms). All eight MCP tools were exercised live (`place_order` only through confirm). |
| Live step-limit verification (real Gemini + real MCP) | Temporary current-code backends on `127.0.0.1:4011` (default budget) and `127.0.0.1:4012` (`AI_MAX_STEPS=2`), same PostgreSQL + MCP, stopped afterwards; existing services on 4000/5001/5173 were not touched. **Default run:** 5 live turns — discovery (`search_restaurants` ×2 + `get_menu`, 174-char text), add `D1472` ×1 (`add_to_cart`, cart total ₹282), preview (`preview_order`, 1 redacted `data-preview`, no `confirmationId`/`cartSignature`, no auto-order), explicit `POST /api/genie/confirm` → `TG-MY2INIVT-764CE4` (`PLACED`, ₹282), duplicate confirm → 409 `ORDER_ALREADY_PLACED`, track → `track_order`, cancel → `cancel_order` → `CANCELLED`. **Step-limit run (`AI_MAX_STEPS=2`):** SSE 200, step tools `[["search_restaurants"], []]` — step 1 called the real MCP tool, the reserved final step had no tools, made zero tool calls and returned 1,319 characters of real assistant text; no stream or tool error. **39/39 assertions passed.** |
| MCP tests & build | **48 passed / 0 failed** across 3 files: 30 MCP server unit, 4 commerce client unit, 14 live integration (real backend processes + real PostgreSQL). `tsc -p tsconfig.json --noEmit` exit 0; `tsc -p tsconfig.json` exit 0 (40 files in `dist/`, unchanged contract). |
| Genie frontend tests | `app.genie.test.jsx`: **12 passed / 12** (ran first), then `app.home.test.jsx`: **7 passed / 7** (includes a regression check that the home-page flow is labelled as an example and points to the live AI agent). |
| Full frontend suite | **187 passed / 0 failed** across 15 files. Production build exit 0. |
| Frontend production build | `node node_modules/vite/bin/vite.js build` **exit 0** — 2,771 modules, built in ~1 s (latest run 1.03 s). `dist/assets/index-Dmr3Mxns.js` 623.15 kB (gzip 187.33 kB), `dist/assets/index-BHMdxZgI.css` 97.34 kB (gzip 18.48 kB). Only warning: some chunks are larger than 500 kB after minification (non-fatal; no dataset JSON in the bundle). |
| Browser verification (Playwright Python, headless Chromium) | **Live end-to-end run passed on desktop 1440×900 and mobile 390×844** against the real stack (no `/api/genie/*` interception), signed-in disposable account, **0 console/page errors, 0 failed requests, no horizontal overflow**. **Desktop:** initial live cart 10 × Schezwan Fried Rice, Royal Co 19, ₹3,003 with "Above ₹2,000" warning; "Cancel my order TG-MY2GBXER-0879EE." → streamed typing/text, `cancel_order` trace shows real `INVALID_STATE`, assistant explained gracefully; "Find vegetarian restaurants." → `search_restaurants` DONE (20 restaurants) + streamed reply; "Preview my order." → `view_cart` + `preview_order` DONE, redacted ORDER PREVIEW card (₹3,003, approval required, confirm disabled, `GET /api/orders` unchanged — no auto-order); tick approval checkbox → confirm enabled → click "Confirm & place order" → ORDER PLACED card `TG-MY2GRVEG-6693D9` (`PLACED`, ₹3,003, Royal Co 19) and live cart 0 items; backend API confirmed the order and emptied cart. **Mobile:** signed-in `/genie`, live cart 10 items, "Show my cart." → `view_cart` DONE + streamed reply, "Preview my order." → `preview_order` DONE + preview card, approval checkbox disabled → enabled → disabled without clicking confirm (no mobile order), reload after desktop confirm shows empty cart. **Earlier pre-key checks (25/25, unconfigured live state + intercepted Genie UI flow) and the live login/logout flow remain valid.** |
| Real AI provider status | **VERIFIED LIVE — Google Gemini `gemini-3.5-flash-lite`.** `AI_PROVIDER_API_KEY` is set only in the gitignored `backend/.env` (empty in the template, absent from source/docs/frontend); `GET /api/genie/status` → `{"configured":true,"provider":"google","model":"gemini-3.5-flash-lite"}`. The original `gemini-2.5-flash` model returned upstream HTTP 404 ("no longer available to new users"), surfaced as the safe message `The AI provider request failed (HTTP 404). Check the provider key, quota and model, then try again.` (preserved in `phase5-model404-transcript.jsonl`). After switching to Google's recommended `gemini-3.5-flash-lite`, genuine inference through `POST /api/genie/chat` returned 200 SSE with real MCP tool calls and streamed deltas, and `/api/genie/confirm` placed a real order through MCP `place_order`. No billing was enabled; the key was never printed or exposed. |
| Documentation | Updated root `README.md`, `ARCHITECTURE.md` (Phase 5 agent architecture, flows, state machine, frontend stack, test strategy, verification status, Phase 6+ planning), `backend/README.md` (env table, Genie API reference, agent modules, tests, limitations), `mcp-server/README.md` (scope notes and test counts), and the env cleanup: single safe template `backend/.env.example`; root/frontend/MCP env templates removed. Phase 6 updated all three with the guardrail matrix, enforcement locations, tests and current totals. No real secrets. |
| Total automated tests | **395 tests passed, 0 failed** across 28 files: backend 149 (9 files) + frontend 187 (15 files) + MCP 48 (3 files) + evaluation harness 11 (1 file). |

Verification artefacts (scripts, screenshots, logs, JSON reporters, sanitized transcripts)
live under `%TEMP%\opencode` and are not part of the repository. Final live-run artefacts:
`phase5_browser_verify_v2.py`, `phase5-browser-report.json` (plus `-partial.json` on
failures), `phase5-shots/` (`desktop-*`, `mobile-*`, `part1-*` PNGs),
`phase5-final-transcript.jsonl`, `phase5-model404-transcript.jsonl`,
`phase5_browser_verify.py` / `phase5-browser-report-part1.json` (earlier pre-key/partial
run) and earlier logs/reporters (`browser-shots-p5\`, `phase5-login-check.*`,
`p5-*-tests.json`). Integration/unit runs and live verification added disposable test users
(including userId 217 for the final live run), carts, confirmations and orders to the local
database through public APIs only; no schema, dataset or existing rows were modified or
deleted. Test orders created by the final live verification: `TG-MY2GBXER-0879EE` (₹282,
`CANCELLED`), `TG-MY2GRVEG-6693D9` (₹3,003, `PLACED`), and from the step-limit verification
run `TG-MY2INIVT-764CE4` (₹282, `CANCELLED`, disposable userId 271).

### Phase 4 verification (performed earlier, still valid — MCP contract unchanged)

| Check | Result |
| --- | --- |
| MCP unit tests | **33 passed / 0 failed** in 2 files: `tests/unit/mcpServer.test.ts` (29) and `tests/unit/commerceClient.test.ts` (4). |
| MCP live integration tests | **13 passed / 0 failed** in `tests/integration/liveBackend.test.ts`: three real backend processes + real PostgreSQL 17.12 + official SDK client; all eight tools end-to-end (D1472 ×2 = ₹524), single-use confirmation, TTL expiry, per-user isolation, guardrails, over-budget D1472 ×9 = ₹2,183 (`APPROVAL_REQUIRED` without approval, success with `approvedOverLimit: true`), simulator tracking and cancel rules. |
| Official MCP Inspector CLI | `@modelcontextprotocol/inspector@2.20.0` CLI: **12/12 checks passed** in one clean run against the running backend + rebuilt MCP server (`tools/list` exactly 8 tools, all eight tools end-to-end, `CONFIRMATION_USED` reuse rejection, missing/invalid token rejection). |
| Genuine SDK live smoke | Official SDK `Client` against the running stack passed (401 without token; session connect; `tools/list` exactly 8; all eight tools executed, order placed then cancelled). |
| MCP build | `tsc -p tsconfig.json --noEmit` exit 0; `tsc -p tsconfig.json` exit 0, 40 files emitted to `mcp-server/dist/`; `node dist/index.js` served `/health` + `/mcp`. |
| Regression baseline at end of Phase 4 | Backend **52/52** (5 files), frontend **179/179** (14 files), frontend build exit 0 — superseded by the Phase 5/6 runs above (backend now 149/9, frontend 187/15). |

### Phase 3 verification (performed earlier, still valid)

| Check | Result |
| --- | --- |
| Backend tests (`backend`, Vitest + supertest + PGlite) | **52 passed / 0 failed** across 5 files at the time: `system.test.js` (8), `catalog.test.js` (13), `auth.test.js` (9), `cart.test.js` (9), `orders.test.js` (13). |
| Frontend tests (`frontend`, Vitest + Testing Library + in-memory mock backend) | **179 passed / 0 failed** across 14 files at the time (121 unit + 58 app integration). |
| Production build | **Passed** — `vite build`; entry JS 645.33 kB (gzip 194.05 kB), CSS 97.20 kB (gzip 18.45 kB); only the non-fatal >500 kB chunk-size warning. |
| Live API + direct-PostgreSQL verification | **46 / 46 checks passed** against `http://127.0.0.1:4000` and PostgreSQL 17.12 using a temporary script outside the repo. |
| Real PostgreSQL migrations + import | **Passed** on PostgreSQL 17.12 — `001_init.sql` applied and recorded; 12 tables (11 domain + `schema_migrations`), 52 constraints, 36 indexes; 120 restaurants and 3,000 dishes imported with 0 rejected, 0 orphan dishes; idempotent re-import updated 120 + 3,000 rows. |
| Browser verification (Playwright Python, headless Chromium) | **34 / 34 checks passed**, 0 console errors, 0 unexpected failed or 4xx/5xx API requests, no horizontal overflow at desktop 1440×900 or mobile 390×844. Covered live home/catalogue, restaurants/search, guest gates, signup/profile, R059 menu, cart persistence, checkout preview → confirmation → placement → track, simulator lifecycle, cancel dialog, scripted Genie and re-login. |

---

## Remaining manual steps

No code work is required to run Phase 5 locally: PostgreSQL 17.12 (user-mode cluster on
`127.0.0.1:5432`), the backend (`http://127.0.0.1:4000`, restarted to load `/api/genie/*`),
the MCP server (`http://127.0.0.1:5001/mcp`, rebuilt `dist/`) and the frontend are working on
this machine. To run the stack yourself after a reboot: start PostgreSQL (command in Quick
start), then the backend (`node src/server.js` in `backend/`), then the MCP server
(`node dist/index.js` in `mcp-server/`, after `node node_modules/typescript/bin/tsc -p
tsconfig.json` if `dist/` is absent), then the frontend dev server. For an MCP client you also
need a bearer token from the backend's signup/login. The MCP server needs no env file — its
built-in defaults match the local stack; optional overrides are listed in
[`mcp-server/README.md`](./mcp-server/README.md).

**Live Genie is already enabled on this machine.** The gitignored `backend/.env` holds a
free-tier Gemini key (never commit it or paste it anywhere) and `GET /api/genie/status`
reports `configured: true` with `gemini-3.5-flash-lite`; real Gemini chat, streaming, MCP
tools, preview and explicit confirmation were verified end-to-end. For another machine:

1. Copy [`backend/.env.example`](./backend/.env.example) to `backend/.env` and create/enter
   your own free-tier API key with one of the providers listed in
   [AI provider setup](#ai-provider-setup-free-tier) (Google AI Studio, Groq, or a free
   OpenRouter model). Do not enable billing and do not paste the key into chat or commit it.
2. Set `AI_PROVIDER_API_KEY=<your-new-key>` in `backend/.env` (the only real env file; the
   template leaves it empty). `AI_PROVIDER=google`, `AI_MODEL_ID=gemini-3.5-flash-lite` and
   `AI_PROVIDER_BASE_URL=` are the defaults; adjust only for another provider/model.
3. Stop the backend (port 4000) and restart it from `backend/` with `node src/server.js`, then
   check `GET /api/genie/status` shows `configured: true`; reload
   `http://localhost:5173/genie` while signed in.
4. Try a real conversation end to end: search → menu → add to cart → preview → tick the
   approval checkbox for orders above ₹2,000 → "Confirm & place order" → Track order. If the
   provider rejects the key, quota or model (401/404/429), the UI shows the safe error notice
   and never invents an answer.

Optional admin-elevated Windows tasks from Phase 3 remain (neither blocks running the stack):

1. **Install PostgreSQL as a Windows service (recommended, optional).** In an **elevated**
   PowerShell / installer (the sandbox could not approve UAC), install PostgreSQL 17 through
   the official EDB installer or `winget install -e --id PostgreSQL.PostgreSQL.17` and let it
   register the Windows service. Then either point `backend/.env` at that service-managed
   cluster and run migrations + import, or keep using the existing user-mode cluster started
   with the `pg_ctl` command above. Registering the existing cluster directly with
   `pg_ctl register -N postgresql-x64-17 -D "$env:LOCALAPPDATA\PostgreSQL\17\data" -S auto`
   is also possible from an elevated shell, but it needs a service account that has access to
   that data directory.
2. **Persist `psql` on the user PATH (optional).** In a normal PowerShell:

   ```powershell
   [Environment]::SetEnvironmentVariable(
     "Path",
     [Environment]::GetEnvironmentVariable("Path", "User") + ";$env:LOCALAPPDATA\Programs\PostgreSQL\17\pgsql\bin",
     "User"
   )
   ```

   This sandbox denied the registry write; until then use the full path
   `%LOCALAPPDATA%\Programs\PostgreSQL\17\pgsql\bin\psql.exe` or extend
   `$env:Path` per session.
3. **Secrets for local admin:** the `postgres` superuser password is stored only in
   `%LOCALAPPDATA%\PostgreSQL\17\postgres-superuser.pw`; the app password exists
   only in `backend/.env`. Rotate both if this machine is shared.
4. **Remote deployment (not done; requires approval):** the backend, MCP server and frontend
   are local only. Exposing them remotely would need TLS/reverse proxy, explicit CORS/MCP
   origins, network controls, a deployment target and user approval — none of that is part of
   Phases 3–5.

---

## Remaining limitations

**AI Genie agent (Phase 5):**

- **Live provider verified, but model lifecycle and tool budget remain operational limits.**
  `gemini-2.5-flash` is retired for new Google API keys (upstream HTTP 404), so the default
  is `gemini-3.5-flash-lite`; `AI_MODEL_ID` can select another model. Real Gemini inference,
  streaming, tool calls, preview, approval and placement were verified live, but provider
  rate limits/quotas were not load-tested and provider-specific tool-calling quality/latency
  can vary. The runtime caps each turn at `AI_MAX_STEPS` (default 8, clamped 1–12), which
  also prevents infinite tool loops. The final allowed generation is reserved for a
  tool-free final answer: the provider receives no tools (`activeTools: []`, `toolChoice:
  "none"`) plus a final-answer instruction, so an exploratory turn ends with real text
  instead of stopping silently after a tool call. A model that ignores the no-tools
  instruction is rejected without executing the tool. If the final step returns no text,
  the runtime emits a short honest fallback notice. No evals harness exists yet.
- **Pending confirmations are single-process and in-memory.** The conversation store is keyed
  by `(userId, conversationId)` with TTL (60 min) and LRU cap (500); a backend restart drops
  pending previews (users preview again) and multiple backend replicas would not share them.
  Chat history is kept client-side in `sessionStorage` per user and re-sent (sanitised and
  bounded server-side), not persisted server-side.
- **Each chat/confirm request opens a fresh MCP session** with the user's bearer token, so
  every turn does `initialize` + `tools/list` + calls and counts against the backend's auth
  rate limit (same per-request auth model as any MCP client). MCP must be running at
  `MCP_URL`; otherwise chat fails closed with 503 `MCP_UNAVAILABLE` / `MCP_TOOLS_MISMATCH`.
- **Live browser verification used disposable test accounts and simulated commerce.** Desktop
  confirmed the above-₹2,000 order; mobile verified the live cart, preview card and approval
  checkbox gating but did not submit an order. Provider 404 handling was observed with the
  retired model; authenticated provider 401/429 and quota responses are handled by the same
  safe error path and unit tests but were not triggered against the live provider. Earlier
  hybrid UI-intercept checks remain historical evidence for the unconfigured state and
  deterministic UI cases.
- **No evaluation harness, voice, group ordering or deployment** exists yet; `evals/` and
  `scripts/` remain placeholders (later phases). `evals/README.md` still describes Phase 2 test
  counts and is not updated by Phase 5 or Phase 6.
- **Phase 6 verification scope:** guardrail tests use the real backend/MCP with scripted
  models and real PostgreSQL (plus isolated PGlite for malformed-record cases); no new live
  Gemini inference call was made for Phase 6. Uncertain dish allergen data fails closed only
  for profiles with saved allergens; a profile with no saved allergens is not blocked by a
  malformed dish row (a known empty allergen list remains valid).

**MCP server (Phase 4):**

- **Local HTTP only; no remote deployment.** Default bind is `127.0.0.1:5001`; there is no
  TLS, public hostname, reverse proxy or container/deployment configuration. Not tested
  beyond localhost.
- **Bearer-token model, no OAuth.** The server is a protected resource only; there is no
  OAuth discovery, dynamic client registration or token issuance. Clients must supply the
  backend-issued bearer token per request. Tokens remain in client config/storage and come
  from the backend's JSON auth responses.
- **In-memory single-process sessions.** MCP sessions live in a `Map` with an idle sweep
  timer; a restart drops MCP sessions (clients re-initialize; PostgreSQL state is unaffected)
  and multiple MCP server replicas would not share sessions.
- **Per-request auth validation shares the backend auth rate limit.** The backend limits
  `/api/auth/*` to 100 requests per 15 minutes per client IP per process in non-test mode
  (10,000 in test mode). Every `/mcp` request and every Genie turn calls
  `GET /api/auth/me`; repeated short-lived CLI sessions or large bursts can receive backend
  `429 RATE_LIMITED`, which the MCP server maps to fail-closed `503 temporarily_unavailable`
  (`Retry-After: 5`) until the window resets or the backend is restarted.
- **Human confirmation is a caller contract at the MCP layer;** the Phase 5 backend agent
  enforces it in code (no `place_order` tool for the LLM, server-held confirmation ID, fresh
  cart check, explicit confirm route). Other MCP clients remain responsible for showing the
  preview and getting explicit user confirmation before calling `place_order`.
- **Simulated commerce.** Orders, status transitions and tracking are simulated; no payment,
  refund, real kitchen or delivery partner.
- **`MCP_CORS_ORIGIN=*` default** is convenient for local development only; configure
  explicit origins for any browser-based client beyond localhost.
- **Shared local test database.** Verification and integration tests add unique test users,
  carts, confirmations and orders to `twiggy_genie` through public APIs; dataset tables are
  unchanged. Clear test data before a clean demo if desired.
- **Environment quirk:** `npm install` / `npm run` wrappers failed with `EPERM` on this
  sandbox; `--ignore-scripts` install and direct `node` CLI invocation were used.

**Phase 3 platform (unchanged):**

- PostgreSQL 17.12 currently runs as a **user-mode process**, not a Windows service, and
  `psql` is not on the persistent user PATH (admin-only steps above remain). After a reboot,
  restart it with `pg_ctl` (see Quick start) or install the service first.
- PGlite remains the test-only PostgreSQL engine/WASM adapter, not SQLite; it never replaces
  the production `pg` connection, which was exercised against real PostgreSQL 17.12.
- Auth uses bearer tokens returned in JSON and stored in `localStorage` by the SPA (hashed at
  rest server-side, TTL-expiring, revoked on logout). HTTP-only cookies/CSRF, email
  verification, password reset and refresh-token rotation are not implemented.
- Rate limiting is in-memory per process; no horizontal scaling/session store beyond
  PostgreSQL-backed sessions.
- ETA uses straight-line Haversine at a fixed assumed 20 km/h, not road routing or traffic.
- Order status changes are driven only by the labelled simulator endpoint; no real kitchen,
  rider or payment integration.
- The importer loads restaurants and dishes; the 40 intents remain in `data/intents.json`.
- The frontend production bundle still exceeds Vite's 500 kB warning threshold (library code,
  not dataset JSON); route-level code splitting is a later optimisation.

---

## Documentation

- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — current Phase 6 system architecture: guardrail
  enforcement matrix (allergens, diets, budget, prompt injection, closed kitchens, confirmation
  abuse), AI Genie agent modules, provider resolution, MCP client wrapper, tools/redaction,
  conversation store and confirm state machine, SSE protocol, frontend agent stack, testing
  strategy, later-phase planning and hardening options.
- [`backend/README.md`](./backend/README.md) — PostgreSQL setup, migrations, importer, env
  vars (incl. AI provider/model config and free-tier setup), full API reference (incl.
  `/api/genie/status|chat|confirm`), error codes, agent architecture, tests, limitations.
- [`mcp-server/README.md`](./mcp-server/README.md) — MCP server architecture, configuration,
  transport/session rules, authentication, all eight tools and schemas, error reference,
  client/Inspector usage, tests, verification and limitations.
- [`backend/.env.example`](./backend/.env.example) — the single safe environment template
  (all 21 backend variables; copy to `backend/.env` on a fresh install; no real secrets).
  `backend/.env` is the only real environment file and is gitignored.
- [`data/README.md`](./data/README.md) — dataset facts, checksums, integrity rules, and how
  the backend and tests use it.
- `evals/` contains the Phase 7 evaluation harness and its automated tests; `scripts/` remains a placeholder for repository-level helper scripts.
