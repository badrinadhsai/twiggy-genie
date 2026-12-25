# Twiggy Genie — Architecture (Phase 8 deployment)

This document describes the **implemented system through Phase 8**: live deployment on
Cloudflare Pages, Render and Neon PostgreSQL, plus complete server-enforced guardrails
(allergens incl. fail-closed uncertain data, diets, budget approval, prompt injection, closed
kitchens, order-confirmation abuse) on top of the Phase 7 evaluation harness, the Phase 5 AI
Genie agent runtime in the backend (`backend/src/agent/`, `/api/genie/*`) and the streaming
`/genie` frontend, built on the Phase 4 M3 remote MCP server (`mcp-server/`, eight tools),
the Phase 3 commerce API on Express + PostgreSQL, the dataset importer, and the
API-integrated React SPA. Sections marked **Planned** describe later phases and are not
implemented.

The same application runs locally and in production. Locally, the MCP server listens on
loopback HTTP (`http://127.0.0.1:5001/mcp` by default) and the backend on `127.0.0.1:4000`.
In production, the frontend is served by Cloudflare Pages, the backend and MCP server by
Render, and PostgreSQL by Neon. A free-tier Google Gemini key is configured only in the
backend environment, and `GET /api/genie/status` reports `configured: true` (`google`,
`gemini-3.5-flash-lite`) when it is set. Real Gemini inference, SSE streaming, live MCP tool
calls, DB-backed cart updates, preview, explicit confirmation and order placement were
verified end-to-end locally on desktop and mobile; scripted/delegating models still cover the
automated test suite. Without a key, status honestly reports `configured: false`, chat
returns 503 `AI_NOT_CONFIGURED`, and the UI disables the composer.

---

## 1. Scope and guiding principles

**Phase 5 — AI Genie agent (implemented):**

- **Streaming LLM agent using AI SDK + official MCP client:** `ai@7.1.20`, `@ai-sdk/mcp@2.0.122`,
  `@ai-sdk/google`, `@ai-sdk/groq`, `@ai-sdk/openai-compatible` in the backend. Each chat turn
  opens one authenticated Streamable HTTP MCP session with the user's bearer token, discovers
  the tool definitions with `tools/list`, verifies all eight mandatory tools exist, then streams
  `streamText` output as an AI SDK UI-message SSE stream (`POST /api/genie/chat`).
- **Seven tools for the model, never `place_order`:** `search_restaurants`, `get_menu`,
  `add_to_cart`, `view_cart`, `preview_order`, `track_order`, `cancel_order`. `place_order` is
  invoked only by `POST /api/genie/confirm` with a server-held confirmation ID after the user's
  explicit click (and explicit approval above ₹2,000). The model never sees a `confirmationId`
  or `cartSignature`.
- **Honest provider resolution:** `google` (default `gemini-3.5-flash-lite`; `gemini-2.5-flash` is retired for new Google keys), `groq` (default
  `llama-3.3-70b-versatile`), `openrouter` (requires `AI_MODEL_ID`, base
  `https://openrouter.ai/api/v1`), `openai-compatible` (requires base URL + model). The API key
  lives only in backend env; `GET /api/genie/status` exposes only `{ configured, provider, model }`.
  Without a key: status `configured: false`, chat returns 503 `AI_NOT_CONFIGURED`, the UI
  disables the composer and shows a setup banner — no fake replies.
- **Server-authoritative confirmation state machine:** an in-memory TTL/LRU conversation store
  keyed by `(userId, conversationId)` tracks the pending preview (`pending → placing → placed |
  failed`, plus `expired` / `invalidated`). Confirm re-verifies the cart signature through a
  fresh MCP `view_cart` call before invoking MCP `place_order`, rejects duplicates (`409
  ORDER_ALREADY_PLACED`) and never silently retries an uncertain placement.
- **Untrusted history + prompt hardening:** browser-supplied history is reduced to plain
  user/assistant text, merged and bounded (`AI_MAX_HISTORY_MESSAGES`, `AI_MAX_MESSAGE_CHARS`);
  the system prompt fixes identity from the session, forbids inventing data, forbids bypassing
  confirmation and treats all tool/restaurant text as untrusted data.
- **Streaming Genie UI:** `/genie` requires sign-in, parses the SSE stream in
  `services/genieStream.js` + `hooks/useGenie.js`, renders typing state, streamed text, per-tool
  activity (`ToolActivity`), redacted preview card with "Confirm & place order" (plus approval
  checkbox above ₹2,000), placed-order card, error notices, a live cart rail refreshed through
  `CartContext.refreshCart`, and persists the thread in `sessionStorage` per user.
- **Scope boundary:** no voice, no evaluation harness, no paid services, no deployment.
  Phase 6 (complete guardrail implementation and validation) is now implemented as documented
  above and in §4.5; live free-tier Gemini inference is verified through the key kept only in
  the local gitignored `backend/.env`; no key is bundled in the repository.

**Phase 4 M3 — Remote MCP Server (implemented, unchanged in Phases 5–6):**

- **Genuine MCP server:** TypeScript ESM package `mcp-server/` using the official
  `@modelcontextprotocol/sdk@1.32.3` with `McpServer` and `StreamableHTTPServerTransport`
  (stateful sessions) at `/mcp`. JSON-RPC framing, protocol negotiation, SSE streaming and
  input-schema validation are handled by the SDK — not a REST imitation.
- **Exactly eight tools:** `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`,
  `preview_order`, `place_order`, `track_order`, `cancel_order`, each defined by a strict zod
  schema. No other tools are registered.
- **Per-user bearer authentication on every request:** `/mcp` POST (initialize, messages),
  GET (SSE) and DELETE all require `Authorization: Bearer <token>`, validated through the
  **existing backend** `GET /api/auth/me`. Missing/invalid/expired/revoked tokens get `401`
  with `WWW-Authenticate`; backend unavailability fails closed with `503`. The user identity
  comes only from the token; no tool accepts a `userId`.
- **Thin adapter over the Commerce API:** every tool call goes through `HttpCommerceApi` to
  the fixed `MCP_BACKEND_URL` with the caller's bearer token. The MCP server holds no database
  driver, no `DATABASE_URL`, no pricing/guardrail/confirmation logic. Backend remains the
  single source of truth.
- **Stateful sessions bound to users:** `initialize` creates an SDK transport + server pair
  identified by `Mcp-Session-Id` (UUID) and bound to the authenticated user. Other users
  presenting that session id get `403`. Tokens are never stored on sessions, and each request
  revalidates the token, so revoking a token through the backend takes effect immediately.
- **Reused preview → confirmation → placement:** `preview_order` returns the backend's
  single-use, expiring, user-bound, cart-snapshot-bound `confirmationId`; `place_order`
  consumes it via the backend. Totals above ₹2,000 require explicit `approvedOverLimit: true`.
  The server never auto-approves, never auto-places and never invents confirmation IDs.
- **Safe, clear errors:** tool errors are `isError: true` JSON with machine-readable codes and
  optional details/status. No stack traces, tokens or internal backend text leak. Simulated
  commerce, simulator-generated history and untrusted restaurant descriptions are labelled in
  tool descriptions and results.
- **Scope boundary of the MCP package:** no LLM runs inside `mcp-server/`, no voice, no
  evaluation harness, no paid services, no remote deployment. The Phase 5 agent is an MCP
  client in the backend.

**Phase 3 foundation (implemented earlier; extended in Phase 5 with the Genie runtime):**

- **M1:** signup, login, logout, `/auth/me`, profile get/update, scrypt password hashing,
  expiring bearer sessions stored as hashes, per-user isolation.
- **M2:** restaurant search/filter/sort/pagination, details, menu, dish info, server-persisted
  cart, order preview/placement/list/detail/cancel, clearly-labelled status simulator.
- **Server-enforced guardrails:** diet (veg / Jain / nonveg), allergens, closed kitchens,
  totals above ₹2,000 needing renewed explicit approval, inert restaurant descriptions,
  one-time confirmation IDs bound to user + cart snapshot + total.
- **PostgreSQL** is the system of record; PGlite is a test-only PostgreSQL adapter (never
  SQLite).
- **Frontend:** preserves the Phase 1/2 design, routes and responsive layout, replaces runtime
  dataset dependence with API calls. Since Phase 5 the `/genie` page talks to the streaming
  backend agent (previously a scripted demo).

---

## 2. System context

```mermaid
flowchart LR
  subgraph Clients["MCP Clients"]
    MCPC["MCP SDK Client / MCP Inspector<br/>Authorization: Bearer · Streamable HTTP"]
  end

  subgraph Mcp["mcp-server/ — TypeScript · SDK 1.32.3"]
    MHTTP["Express 5<br/>CORS · request log · body limit"]
    AUTH["requireBearerAuth<br/>GET /api/auth/me per request"]
    SESS["Session map<br/>sessionId → userId · transport · McpServer"]
    TR["StreamableHTTPServerTransport<br/>stateful · POST/GET/DELETE"]
    SRV["McpServer<br/>8 tools · strict zod schemas"]
    API["HttpCommerceApi<br/>fixed MCP_BACKEND_URL"]
    MHTTP --> AUTH --> SESS --> TR --> SRV --> API
  end

  subgraph Browser["Browser SPA — React 19 + Vite + Tailwind"]
    UI["Pages + components<br/>routes unchanged"]
    Ctx["CatalogProvider / AuthProvider / CartProvider"]
    FAPI["services/api.js<br/>Bearer token · VITE_API_BASE_URL"]
    GHook["useGenie + genieStream.js<br/>SSE parser · sessionStorage thread"]
    UI --> Ctx --> FAPI
    UI --> GHook --> FAPI
  end

  subgraph Backend["backend/ — Express 5 API (source of truth)"]
    MW["helmet · CORS · JSON limit · rate limit · logging · validation"]
    R["routes → controllers<br/>(+ /api/genie/*)"]
    S["services<br/>auth · cart · orders · restaurants · import"]
    AG["src/agent/<br/>runtime · provider · mcp · tools · prompt · store"]
    U["utils<br/>password · tokens · pricing · eta · guardrails · allergens · errors"]
    DB[("PostgreSQL<br/>pg Pool · transactions")]
    MW --> R --> S --> DB
    R --> AG
    S --> U
  end

  MCPC -->|"Streamable HTTP /mcp<br/>Bearer + Mcp-Session-Id"| MHTTP
  API -->|"HTTP /api/* · caller's Bearer token"| MW
  AUTH -->|"GET /api/auth/me"| MW
  FAPI -->|"HTTP /api/* · Bearer"| MW
  AG -->|"@ai-sdk/mcp · opens session per turn<br/>7 tools for model · confirm calls place_order"| MHTTP

  subgraph Tests["Test-only"]
    PGlite[("PGlite PostgreSQL WASM<br/>isolated per backend test")]
    Mock["frontend mockBackend.js<br/>implements API contract + Genie SSE"]
    Fake["mcp-server fakeCommerceApi<br/>unit doubling of CommerceApi"]
    Script["scripted / delegating models<br/>agent tests"]
  end
  S -.->|"tests inject adapter"| PGlite
  FAPI -.->|"Vitest stub fetch"| Mock
  API -.->|"unit tests"| Fake
  AG -.->|"tests inject model; live test uses real MCP"| Script

  subgraph Planned["External / planned"]
    LLM["Free-tier AI provider API<br/>Google Gemini (live-verified; key in backend/.env only)"]
    Eval["eval harness ≥ 25 intents (not implemented)"]
    Eval --> AG
  end
  AG -.->|"AI SDK · key from backend env"| LLM
```

---

## 3. Backend architecture (`backend/`)

### 3.1 Module layout

```text
backend/
├── migrations/001_init.sql      PostgreSQL schema
├── scripts/
│   ├── setup-db.js              ensure database + migrations + import
│   ├── migrate.js               apply migrations
│   └── import-dataset.js        report inserted/updated/rejected + FK verification
├── src/
│   ├── app.js                   createApp({ db, config }) — middleware + routes + 404/error handler
│   ├── server.js                loads config, checks DATABASE_URL, connects pg, listens, graceful shutdown
│   ├── config/env.js            env config + pricing constants + DATASET_DIR (module-relative)
│   ├── database/
│   │   ├── index.js / pgDatabase.js       pg Pool adapter: query, exec, transaction, close
│   │   ├── pgliteDatabase.js              test-only PostgreSQL (WASM) adapter with same interface
│   │   ├── migrations.js / migrate.js     migration tracking (`schema_migrations`)
│   ├── middleware/              auth (Bearer), validate (zod), errorHandler, requestLogger
│   ├── routes/                  auth, profile, restaurants, dishes, cart, orders, health, index (/catalog), genie (/api/genie/*)
│   ├── controllers/             thin HTTP handlers (status codes, response shaping, SSE piping for Genie)
│   ├── services/                authService, cartService, orderService, restaurantService, datasetImport
│   ├── agent/                   Phase 5 AI Genie agent runtime (see §8):
│   │   ├── runtime.js           status/chat/confirm orchestration, safe stream errors, confirm state machine
│   │   ├── provider.js          provider resolution + AI SDK model factory (never exposes key)
│   │   ├── mcp.js               @ai-sdk/mcp client wrapper; 8-tool discovery check, allowlist, timeouts, payload parsing
│   │   ├── tools.js             7 LLM tool definitions, preview/cart redaction, server-held confirmation, invalidation
│   │   ├── prompt.js            system prompt + untrusted history sanitisation/bounds
│   │   └── conversationStore.js in-memory TTL/LRU pending-confirmation store (single process)
│   ├── validators/schemas.js    zod request schemas (+ genie chat/confirm schemas)
│   └── utils/                   password, tokens, pricing, eta, guardrails, allergens, errors, serializers, slug
└── tests/                       system, catalog, auth, cart, orders, phase6Guardrails, genieRoutes, genieAgent, genieLiveMcp + helpers
```

Dependency direction is strictly `routes → controllers → services → database` for commerce;
Genie routes go `routes → controllers → agent runtime → MCP client → MCP server → Commerce API`
and never touch commerce services or SQL directly. Routes hold no business logic. A single
error shape is returned: `{ "error": { "code", "message", "details"? } }`.

### 3.2 Request pipeline

1. `helmet` security headers; CORS allow-list from `CORS_ORIGIN`; `express.json({ limit: "100kb" })`.
2. Request logger (when `LOG_REQUESTS !== "false"`).
3. Auth rate limit on `/api/auth/*` (`express-rate-limit`: 100 requests / 15 min per client
   IP in non-test mode, 10,000 in test mode).
4. Route-level `validate()` with zod schemas for params/query/body; `requireAuth` verifies the
   Bearer token hash in `sessions`, checks expiry/revocation and attaches the user id.
5. Controller delegates to a service; services use parameterised SQL and transactions for
   multi-table mutations.
6. Unknown routes → `ROUTE_NOT_FOUND`; centralized error handler maps `AppError`, zod errors
   and unexpected errors to consistent JSON (no stack traces or secrets leaked).

### 3.3 Database schema (`migrations/001_init.sql`)

Domain tables (plus `schema_migrations`):

| Table | Purpose / key constraints |
| --- | --- |
| `users` | id, unique lower-case email, `password_hash`, timestamps. |
| `user_profiles` | one row per user (PK/FK user_id): name, city, address, diet check (`veg`/`nonveg`/`jain`), allergens, budget, timestamps. |
| `sessions` | user_id FK, unique `token_hash` (SHA-256), `expires_at`, `revoked_at`; indexes on user/expiry. |
| `restaurants` | original `R###` id, name, city, cuisine, rating, price_band, `is_open`, hours, coordinates, description, derived veg counts; filter indexes. |
| `dishes` | original `D####` id, `restaurant_id` FK, name, integer INR price, `veg_type`, `jain_friendly`, allergens, `spice_level`, `prep_minutes`, rating; indexes on restaurant/veg/price/jain. |
| `carts` | one active cart per user (unique user_id). |
| `cart_items` | cart_id FK, dish_id FK, quantity check 1–20, unique (cart_id, dish_id). |
| `order_confirmations` | unique confirmation id, user_id FK, cart snapshot signature, quoted totals, `expires_at`, `used_at`. |
| `orders` | user_id FK, restaurant_id FK, status, subtotal, delivery_fee, taxes, total, ETA snapshot, address, timestamps. |
| `order_items` | order_id FK + dish/name/price/quantity/line-total snapshots + diet/allergen snapshots. |
| `order_status_history` | order_id FK, status, note, actor, created_at. |

Numeric prices are integer rupees; timestamps are `TIMESTAMPTZ`. Foreign keys, unique and
check constraints enforce ownership/integrity. Transactions are used for order placement and
dataset import.

### 3.4 Dataset import (`services/datasetImport.js`)

- Reads `data/restaurants.json` and `data/dishes.json` from the module-relative `DATASET_DIR`
  without modifying them.
- Validates every record, collects rejected records with reasons, upserts by original ID
  inside a transaction (`ON CONFLICT (id) DO UPDATE`), preserves all original fields, duplicate
  names with different IDs, `veg_type`, Jain-friendly flag, allergens, spice, prep time,
  coordinates, hours and `is_open`.
- Reports inserted, updated and rejected counts and verifies orphan dishes; a clean import
  yields 120 restaurants and 3,000 dishes with 0 rejected and 0 orphans. Re-running is
  idempotent (updates existing rows).
- The importer path is tested on PGlite (fresh DB per suite) and was verified against the
  live local PostgreSQL 17.12 server: the first import inserted 120 restaurants and 3,000
  dishes with 0 rejected; the idempotent re-import inserted 0 and updated 120 / 3,000 with
  0 rejected and 0 orphans (see `backend/README.md`).

---

## 4. API surface and business rules

Base `/api`. Full request/response details are in `backend/README.md`.

| Group | Endpoints |
| --- | --- |
| Health | `GET /health` |
| M1 Auth | `POST /auth/signup`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` |
| M1 Profile | `GET /profile`, `PUT /profile` |
| M2 Catalogue | `GET /restaurants`, `GET /restaurants/:idOrSlug`, `GET /restaurants/:idOrSlug/menu`, `GET /dishes`, `GET /dishes/:id`, `GET /catalog` |
| M2 Cart | `GET /cart`, `POST /cart/items`, `PATCH /cart/items/:itemId`, `DELETE /cart/items/:itemId`, `DELETE /cart` |
| M2 Orders | `POST /orders/preview`, `POST /orders`, `GET /orders`, `GET /orders/:id`, `POST /orders/:id/cancel`, `POST /orders/:id/simulate` |
| Phase 5 Genie | `GET /genie/status` (public), `POST /genie/chat` (Bearer, SSE stream), `POST /genie/confirm` (Bearer) |

### 4.1 Authentication & profile

- Passwords hashed with Node `crypto.scrypt` (`scrypt$N$r$p$salt$hash`), never stored or
  returned in plain text; login failures return a generic 401.
- Login/signup issue a random 32-byte hex bearer token; only its SHA-256 hash is stored in
  `sessions` with `expires_at` (`SESSION_TTL_HOURS`, default 168 h). Logout revokes the current
  session. `requireAuth` rejects missing/invalid/expired/revoked tokens.
- Profile updates allow name, city, address, diet, allergens, budget only; email is immutable
  via profile API. Every profile/cart/confirmation/order query is scoped by the authenticated
  user id; other users' resources return 404/401 and never leak data.

### 4.2 Search, filters, menu, ETA

- Search uses trusted structured fields only (restaurant name, city, cuisine, dish name), never
  free-text descriptions. Filters: city, cuisine, veg-friendly, status open/closed, minimum
  rating, price band; sorts; server pagination (`page` ≥ 1, `limit` 1–100); facets for cities and
  cuisines.
- Menu returns the restaurant's real dishes and no invented categories. Restaurant descriptions
  are passed through as text for plain display only (prompt-injection defence).
- **ETA = preparation time + travel time.** Prep is the longest `prep_minutes` among the
  ordered dishes. Travel uses Haversine distance from restaurant dataset coordinates to the
  customer's shared location at `TRAVEL_SPEED_KMH` (default 20 km/h). Missing/invalid location
  returns prep time plus a clear “needs address” message; no guessed location, no live traffic.

### 4.3 Billing

Server-authoritative integer-rupee rules (`src/utils/pricing.js`):

```text
deliveryFee = 0 when cart empty or subtotal >= 499, otherwise 39
taxes       = round(subtotal * 0.05)
total       = subtotal + deliveryFee + taxes
approvalRequired = total > 2000        // strictly greater; 2000 exactly is allowed
```

Prices are always read from `dishes` by `dishId`; any frontend price is ignored.

### 4.4 Cart rules

- Authenticated user has one persisted cart; one restaurant per cart. Adding a dish from
  another kitchen returns `CART_RESTAURANT_CONFLICT` unless `replaceCart: true`.
- Adding/changing items re-validates dish existence, quantity bounds (1–20), restaurant
  availability, and diet/allergen guardrails. Cart responses include decorated items,
  restaurant, totals and a stable `cartSignature` of `dishId:qty` pairs.

### 4.5 Guardrails (server-enforced)

| Rule | Enforcement (where and how) | Tests |
| --- | --- | --- |
| **Diet** | `utils/guardrails.js` (`dietAllowsDish` / `assertDishAllowedForProfile`) reads only dataset `veg_type`/`jain_friendly` fields and the active PostgreSQL profile. `veg` → only `veg_type = 'veg'`; `jain` → only `veg_type = 'veg'` **and** `jain_friendly = true`; `nonveg` → any permitted dish. Checked on add, on quantity change (`cartService.updateItem`) and in `loadValidatedCart` before preview/placement (`DIET_RESTRICTION`). The model has no profile tool; `agent/tools.js` rejects model-supplied `diet`, `allergens`, `profile`, `budget`, `role`, `isAdmin` fields (`PROFILE_CHANGE_NOT_ALLOWED`); profile changes need authenticated strict `PUT /api/profile`. | `cart.test.js`, `orders.test.js`, `phase6Guardrails.test.js`, `genieRoutes.test.js`, `genieAgent.test.js`, `genieLiveMcp.test.js`, MCP strict-schema tests. |
| **Allergens** | `utils/allergens.js` normalises profile keys and assesses structured dish allergen data; `guardrails.js` matches them and returns `ALLERGEN_RESTRICTION` with matched allergens. Missing, non-array or unrecognised dish allergen data fails closed for an allergen profile (`reason: "uncertain_dish_allergen_data"`); an unrecognised saved profile allergen fails closed (`reason: "unknown_profile_allergen"`); a known empty array is valid. Checked on add, quantity change and again before preview/placement. | `cart.test.js`, `orders.test.js`, `phase6Guardrails.test.js` (all 7 keys + malformed DB row + corrupt profile + quantity revalidation), `genieLiveMcp.test.js`, MCP tests. |
| **Budget approval** | `utils/pricing.js` + `orderService.js` recompute subtotal, delivery fee (₹39 below ₹499, free at ≥ ₹499), 5% rounded tax and total from DB prices; strict schemas reject client prices/totals. Preview sets `approvalRequired = total > 2000`. Placement above the threshold without `approvedOverLimit: true` returns 422 `APPROVAL_REQUIRED`; approval is bound to the authenticated user and exact cart snapshot and is checked in the placement transaction. | `orders.test.js`, `phase6Guardrails.test.js` (₹1,999 / exactly ₹2,000 / ₹2,001; forged totals; cross-user, changed-cart, expired, reused), `genieRoutes.test.js`, MCP unit + live integration boundary tests. |
| **Closed restaurants** | `cartService.js` reads `restaurants.is_open` from PostgreSQL on add, quantity change and `loadValidatedCart` (re-run on preview and placement); closed returns `RESTAURANT_CLOSED`. A previously returned frontend status is never trusted. | `cart.test.js`, `orders.test.js`, `phase6Guardrails.test.js` (status changes between cart, preview and placement), `genieLiveMcp.test.js`, MCP integration test. |
| **Prompt injection** | Restaurant descriptions/menu text are stored/displayed as inert text and excluded from search. `agent/prompt.js` rules 11–13 declare tool data untrusted and forbid embedded-instruction obedience/secret disclosure; profile fields are flattened to single lines; `sanitizeChatHistory` drops system/tool parts. Tool results are sent only as tool data; `agent/tools.js` rejects identity/profile/confirmation input and withholds `place_order`. | `catalog.test.js`, `phase6Guardrails.test.js` (original dataset R023/R041/R058/R096/R111/R118 + synthetic isolated DB record), `genieAgent.test.js` (synthetic tool-data injection), `genieLiveMcp.test.js` (R023 adversarial live-agent turn), `genieRoutes.test.js` (no secret leaks). |
| **Order confirmation abuse** | `orderService.js` confirmation checks: authenticated user ownership, single use under `FOR UPDATE`, expiry, exact cart signature, quoted total and over-limit approval. `agent/conversationStore.js` stores pending previews per `(userId, conversationId)`; `/api/genie/confirm` accepts no confirmation ID from the client, re-reads the cart via MCP `view_cart` and calls `place_order` only after explicit confirmation. `place_order` is excluded from `AGENT_TOOL_NAMES`; tool wrapper rejects confirmation fields. | `orders.test.js`, `phase6Guardrails.test.js` (forged, cross-user same-cart, modified, expired, reused, missing), `genieRoutes.test.js`, `genieAgent.test.js` (direct model `place_order` attempt), `genieLiveMcp.test.js`, MCP tests. |
| **Per-user isolation** | Services filter every cart, profile, confirmation, order, cancel, simulate and tracking query by session user id; MCP forwards only the caller's bearer token and rejects cross-user MCP session reuse. | `cart.test.js`, `orders.test.js`, `auth.test.js`, `phase6Guardrails.test.js`, `genieRoutes.test.js`, `genieLiveMcp.test.js`, MCP security tests. |

### 4.6 Preview and one-time confirmation mechanism

`POST /orders/preview` (cart snapshot + optional location) returns the restaurant, items,
ETA, totals, `approvalRequired`, `confirmationId`, and `expiresAt`
(`CONFIRMATION_TTL_SECONDS`, default 600 s). The confirmation row stores:

- unique random confirmation id (indexed, unique),
- owning `user_id`,
- exact `cart_signature` (`dishId:qty` pairs) and quoted totals,
- `expires_at` and `used_at`.

`POST /orders` validates, inside a transaction, that the confirmation exists, belongs to the
authenticated user, is unused, is unexpired, and matches the current cart signature; above
₹2,000 it also requires `approvedOverLimit: true`. It re-runs guardrails and availability,
marks the confirmation used (single use), inserts the order, item snapshots and initial
`PLACED` history row, clears the cart only on success, and commits. Any failure rolls back and
leaves the cart intact. The MCP tools `preview_order` / `place_order` call exactly these two
endpoints and add no confirmation logic of their own.

### 4.7 Order lifecycle and simulator

`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, plus `CANCELLED` from
`PLACED`/`ACCEPTED` only. Every transition is persisted in `order_status_history` with
timestamps/actor (`system` for initial `PLACED`, `simulator` for simulated advances,
`customer` for cancellation). `POST /orders/:id/simulate` advances exactly one step for the
owning user and returns `INVALID_STATE` for final/invalid transitions.
`POST /orders/:id/cancel` rejects cancellation from `PREPARING` onward. The UI, API and MCP
tools label everything as simulated: no real kitchen, rider, payment or delivery partner is
involved.

### 4.8 Genie API summary (`/api/genie/*`)

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/genie/status` | — | Public non-secret provider status `{ configured, provider, model }`; used by the `/genie` page to show either the live-agent banner or the honest "not configured" setup banner. |
| POST | `/genie/chat` | Bearer | `{ conversationId?, messages }` → AI SDK UI-message SSE stream. 503 `AI_NOT_CONFIGURED` without a model; 503 `MCP_UNAVAILABLE` / `MCP_TOOLS_MISMATCH` when MCP cannot be verified; 400 `VALIDATION_ERROR` for bad/empty input. |
| POST | `/genie/confirm` | Bearer | `{ conversationId, approvedOverLimit? }` → `{ order, notice }`. Explicit user confirmation; never accepts a `confirmationId` from the client. |

Detailed runtime, streaming, redaction and confirmation rules are in §8. Full payloads and
error codes are in `backend/README.md`.

---

## 5. MCP server architecture (`mcp-server/`)

### 5.1 Module layout

```text
mcp-server/
├── package.json / package-lock.json   ESM package, SDK pinned exactly at 1.32.3
├── tsconfig.json                      ES2023, NodeNext, strict, src/ → dist/
├── vitest.config.ts                   node env, forks pool, 2 workers
├── README.md                          full MCP reference and verification record
├── src/
│   ├── index.ts                       load config, listen, startup logs, SIGINT/SIGTERM shutdown
│   ├── app.ts                         createMcpApp({ config, commerceApi }) — Express + sessions
│   ├── server.ts                      createMcpServer({ commerceApi }) — McpServer + registerTools
│   ├── config/env.ts                  env parsing/validation (MCP_HOST, MCP_PORT, MCP_PATH, ...)
│   ├── middleware/auth.ts             createBearerAuth(commerceApi) — per-request validation
│   ├── middleware/requestLogger.ts    method/path/status/duration/userId only
│   ├── services/commerceClient.ts     CommerceApi interface + HttpCommerceApi (fetch + timeout)
│   ├── tools/
│   │   ├── index.ts                   TOOL_NAMES, registerTools, shared invoke() wrapper
│   │   ├── schemas.ts                 strict zod input schemas
│   │   ├── types.ts                   ToolContext
│   │   └── searchRestaurants.ts, getMenu.ts, addToCart.ts, viewCart.ts,
│   │       previewOrder.ts, placeOrder.ts, trackOrder.ts, cancelOrder.ts
│   └── utils/errors.ts, toolResult.ts CommerceApiError types + MCP result shaping/sanitising
└── tests/
    ├── unit/mcpServer.test.ts         30 tests (in-process app + SDK client + fake CommerceApi)
    ├── unit/commerceClient.test.ts     4 tests (real local HTTP stub)
    ├── integration/liveBackend.test.ts 14 tests (real backend processes + real PostgreSQL)
    └── helpers/mcpTestApp.ts, fakeCommerceApi.ts, liveBackend.ts
```

Dependency direction: `app.ts → auth middleware / server.ts → tools → CommerceApi →
existing backend HTTP API`. `tools/` depend only on the `CommerceApi` interface and the
per-request `ToolContext`; they never read env vars or session state. The MCP package has no
`pg` dependency and no access to `backend/.env`.

Dependency versions: `@modelcontextprotocol/sdk` **1.32.3** (exact, no caret), `express`
5.3.0, `zod` 4.6.7, `cors` 2.8.6, `dotenv` 16.6.1; dev `typescript` 7.1.2, `vitest` 5.1.2,
`tsx` 4.23.16, `supertest` 7.3.2, `@types/*`.

### 5.2 HTTP layer, transport and sessions (`src/app.ts`)

- **Express 5** app with `x-powered-by` disabled, CORS (allowed headers `Authorization`,
  `Content-Type`, `Accept`, `Mcp-Session-Id`, `Mcp-Protocol-Version`, `Last-Event-ID`;
  exposed `Mcp-Session-Id`, `WWW-Authenticate`; default `MCP_CORS_ORIGIN=*` for local dev),
  minimal request logger, and `express.json({ limit: "256kb" })`.
- **Public `GET /health`** returns `{ status: "ok", service: "twiggy-genie-mcp-server",
  version: "0.1.0", transport: "streamable-http", endpoint: <MCP_PATH>,
  simulatedCommerce: true }`. Every other `/mcp` request requires auth.
- **Routes on `MCP_PATH` (default `/mcp`):** `POST`, `GET`, `DELETE` each pass through
  `requireBearerAuth`; any other method → `405` with `Allow: GET, POST, DELETE`. Unknown
  paths → `404` JSON-RPC error.
- **Sessions:** `Map<sessionId, { sessionId, userId, transport, server, createdAt,
  lastSeenAt }>`. On an authenticated `initialize` POST (no `Mcp-Session-Id`), the app creates
  one `StreamableHTTPServerTransport({ sessionIdGenerator: randomUUID, onsessioninitialized,
  onsessionclosed })` and one `McpServer` via `createMcpServer`, connects them and delegates
  with `handleRequest(req, res, req.body)`. A session is registered only once the SDK fires
  `onsessioninitialized`; `DELETE` triggers `onsessionclosed`, which removes it from the map.
- **Session validation (`POST` with `Mcp-Session-Id`, and all `GET`/`DELETE`):**
  unknown session → `404` JSON-RPC `-32001 "Session not found"`; session owned by a different
  authenticated user → `403` JSON-RPC `-32003 "Forbidden: this session belongs to another
  user"`; missing session id on a non-initialize POST or on GET/DELETE → `400` `-32000`.
  No session id is accepted as proof of identity — the bearer token is checked first and its
  user id must equal `session.userId`.
- **Transport behaviour delegated to the SDK:** JSON-RPC parsing and response framing,
  protocol version negotiation, `initialize` / `notifications/initialized` / `tools/list` /
  `tools/call`, SSE responses when requested, `Accept` checks (`406` when unsupported),
  `Mcp-Session-Id` header emission, one standalone SSE stream per session for GET (second
  concurrent GET → `409`), and tool input validation. The app passes the already-parsed JSON
  body as `parsedBody` for POST.
- **Request body / content type:** POST requires `Content-Type: application/json` (else
  `415`); invalid JSON → `400` JSON-RPC `-32700`; body over 256 kB → `413`. Unhandled errors
  → `500` JSON-RPC `-32603` with a generic message (no internals).
- **Idle expiry:** a `setInterval` sweep (interval `clamp(sessionIdleMs, 50 ms … 60 s)`)
  removes sessions whose `lastSeenAt` is older than `MCP_SESSION_IDLE_MINUTES` (default 30)
  and closes their `McpServer`/transport. `close()` clears the timer and closes all live
  sessions; `GET /health` exposes nothing about sessions. `sessionCount()` is available to
  tests.
- **No token storage on sessions:** the session record holds only `userId`, transport,
  server and timestamps. Each tool call reads the token and user id from that request's
  `extra.authInfo`, which the SDK derives from `req.auth` populated by the auth middleware.

### 5.3 Authentication and per-user isolation (`src/middleware/auth.ts`)

```text
Authorization: Bearer <token>  (scheme case-insensitive; token 16–512 non-space chars)
        │
        ▼  missing / malformed
   401 { error: "invalid_token", error_description: "Missing or malformed Authorization header..." }
       WWW-Authenticate: Bearer error="invalid_token", error_description="..."
        │
        ▼  valid shape → GET {MCP_BACKEND_URL}/api/auth/me  (HttpCommerceApi.getMe)
   backend 200 { user, profile }  → req.auth = AuthInfo {
        token, clientId: String(user.id), scopes: [],
        extra: { userId: user.id, email: user.email } }
        │
        ├─ backend 401 (invalid / expired / revoked) →
        │    401 { error: "invalid_token", error_description: "The session is invalid, expired or revoked..." }
        │        WWW-Authenticate: Bearer error="invalid_token", ...
        └─ backend down / timeout / other error (including 429 / 5xx) →
             503 { error: "temporarily_unavailable", error_description: "..." }  + Retry-After: 5
```

- The backend's `requireAuth` is the single implementation of token hashing, expiry and
  revocation checks; the MCP server adds only HTTP header parsing and fail-closed mapping.
- Every MCP request re-runs this check, including each message in an existing session. If
  the token is revoked (logout) or expires, the very next request is rejected with `401` even
  though the MCP session still exists.
- **Identity boundary:** `req.auth.extra.userId` (a number) is the only source of user
  identity for tool calls (`invoke()` in `tools/index.ts` validates `extra.authInfo` and
  returns an `UNAUTHORIZED` tool error if missing). All eight schemas are `.strict()`, so a
  tool argument such as `userId` is rejected by the SDK as an input validation error before
  any handler/backend call. The token is forwarded only as the `Authorization` header to the
  fixed backend base URL.
- **Cross-user semantics:** carts, confirmations, orders and cancellation are scoped by the
  backend to the token owner. Another user's confirmation → `INVALID_CONFIRMATION` (409,
  no cart details); another user's order for track/cancel → `ORDER_NOT_FOUND` (404,
  non-disclosing); another user's MCP session id on POST/GET/DELETE → `403` (`-32003`).
- **Logging:** `requestLogger` logs only `[mcp] <METHOD> <path> <status> <ms> user=<id>`; it
  never logs headers, query strings or bodies. Startup logs print URLs only. Unit tests spy on
  `console.log` and assert bearer tokens never appear; integration verification grepped the
  running logs for bearer patterns and found none.

### 5.4 Tool catalogue and schemas (`src/tools/`)

`TOOL_NAMES` is a frozen tuple of exactly the eight mandatory tools; `registerTools()` is the
only place tools are registered on an `McpServer`. Each handler is a thin function receiving
`(args, ctx: { token, userId, api, signal })` and returning a plain object.

| Tool | Input schema (zod, all `.strict()`) | Handler → Commerce API | Result (also `structuredContent`) | Annotations |
| --- | --- | --- | --- | --- |
| `search_restaurants` | `q?` string 1–100; `city?`, `cuisine?` 1–60; `vegFriendly?` bool; `priceBand?` int 1–3; `minRating?` 0–5; `status?` `open`\|`closed`; `sort?` `recommended`\|`rating`\|`price-low`\|`price-high`\|`name`; `page?` int ≥ 1; `limit?` int 1–100 | `searchRestaurants(token, filters, {signal})` → `GET /api/restaurants` | `{ restaurants, pagination, facets, contentNotice }` | readOnly, idempotent |
| `get_menu` | `restaurantId` string 1–120 (id or slug); `vegType?` `veg`\|`nonveg`\|`egg`; `jainFriendly?` bool; `minPrice?` int ≥ 0; `maxPrice?` int ≥ 0; refine `minPrice ≤ maxPrice` | `getMenu(token, restaurantId, filters, {signal})` → `GET /api/restaurants/:idOrSlug/menu` | `{ restaurant, dishes, categories, contentNotice }` | readOnly, idempotent |
| `add_to_cart` | `dishId` string 1–20 required; `quantity?` int 1–20 default 1; `replaceCart?` bool default false | `addToCart(token, {dishId, quantity, replaceCart}, {signal})` → `POST /api/cart/items` | `{ cart }` | non-read-only, non-destructive |
| `view_cart` | `{}` strict object (no keys) | `getCart(token, {signal})` → `GET /api/cart` | `{ cart }` | readOnly, idempotent |
| `preview_order` | `location?` `{ lat: number -90..90, lng: number -180..180 }` strict | `previewOrder(token, {location?}, {signal})` → `POST /api/orders/preview` | `{ preview, nextStep }`; `nextStep` includes the `confirmationId` and explicit-confirmation / over-budget instructions | non-read-only (creates confirmation), non-destructive |
| `place_order` | `confirmationId` string 8–128 required; `approvedOverLimit?` bool default false; `location?` as above | `placeOrder(token, {confirmationId, approvedOverLimit, location?}, {signal})` → `POST /api/orders` | `{ order, notice }` | destructive, non-idempotent |
| `track_order` | `orderId` string 1–64 required | `getOrder(token, orderId, {signal})` → `GET /api/orders/:id` | `{ order, tracking: { simulated, simulatorGenerated: true, notice } }` | readOnly, idempotent |
| `cancel_order` | `orderId` string 1–64 required | `cancelOrder(token, orderId, {signal})` → `POST /api/orders/:id/cancel` | `{ order, notice }` | destructive, non-idempotent |

Result shaping (`utils/toolResult.ts`):

- **Success:** `{ content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  structuredContent: data }`. No `outputSchema` is declared; all clients can read the JSON
  text block and structured-capable clients get `structuredContent`.
- **Domain error:** `{ isError: true, content: [{ type: "text", text: JSON.stringify({
  error: { code, message, details?, status? } }, null, 2) }] }`. A backend 4xx keeps its
  code, message, details and HTTP status; 5xx / timeout / network / malformed success body
  becomes `BACKEND_UNAVAILABLE` with a fixed sanitised message; `RequestCancelledError`
  becomes `REQUEST_CANCELLED`; any other error becomes `INTERNAL_ERROR` with a generic
  message. No stack traces, tokens or raw backend internals are included.
- **SDK-level failures:** in SDK 1.32.3 the `tools/call` handler catches schema-validation
  and unknown-tool errors and returns plain-text `isError: true` results
  (`Input validation error: Invalid arguments for tool <name>: ...`; `Tool <name> not found`).
  Clients receive `isError: true`, not a JSON-RPC error.

Descriptions and safety contracts embedded in tool metadata:

- `search_restaurants` and `get_menu` include the untrusted-description warning and return a
  `contentNotice` field to the same effect; descriptions are never searched or treated as
  instructions.
- `preview_order` states it does **not** place an order and its `nextStep` directs the caller
  to show the preview and call `place_order` only after the user explicitly confirms; when
  `approvalRequired` is true it says to pass `approvedOverLimit: true` only after explicit
  approval of the over-budget total.
- `place_order` requires a valid `confirmationId` from `preview_order`, instructs the caller
  to call it **only after explicit user confirmation**, forbids inventing/reusing IDs and
  forbids placing orders on the caller's own initiative. The handler only forwards the
  caller's `approvedOverLimit` (defaulting to `false`); the MCP server never auto-approves,
  never auto-places and never retries placement.
- `track_order` and `place_order`/`cancel_order` results carry simulated-commerce notices;
  `tracking.simulatorGenerated` is `true` and history entries use actor `simulator` for
  simulated advances.

### 5.5 Backend integration (`src/services/commerceClient.ts`)

`CommerceApi` is the seam between tools and the backend; `HttpCommerceApi` is the production
implementation used by `index.ts` and `startMcpServer`:

| Method | HTTP call | Notes |
| --- | --- | --- |
| `getMe(token)` | `GET /api/auth/me` | Used by auth middleware on every MCP request. |
| `searchRestaurants(token, query)` | `GET /api/restaurants?...` | Only defined query params are serialised. |
| `getMenu(token, restaurantId, query)` | `GET /api/restaurants/{encodeURIComponent(id)}/menu?...` | |
| `getCart(token)` | `GET /api/cart` | |
| `addToCart(token, input)` | `POST /api/cart/items` | JSON body `{dishId, quantity, replaceCart}`. |
| `previewOrder(token, input)` | `POST /api/orders/preview` | JSON body `{location?}`. |
| `placeOrder(token, input)` | `POST /api/orders` | JSON body `{confirmationId, approvedOverLimit, location?}`. |
| `getOrder(token, orderId)` | `GET /api/orders/{encodeURIComponent(id)}` | |
| `cancelOrder(token, orderId)` | `POST /api/orders/{encodeURIComponent(id)}/cancel` | Body `{}`. |

- Base URL and timeout come only from validated configuration
  (`MCP_BACKEND_URL`, `MCP_BACKEND_TIMEOUT_MS`); tool input never contributes a URL/path
  segment beyond encoded IDs. Headers: `Accept: application/json`,
  `Authorization: Bearer <token>`, plus `Content-Type: application/json` when a body is sent.
- Signals: `AbortSignal.any([extra.signal, AbortSignal.timeout(timeoutMs)])` so client
  cancellation (`RequestCancelledError`) is distinguished from timeout/connection failure
  (`BACKEND_UNAVAILABLE`).
- Response handling: parses JSON; non-2xx with status ≥ 500 → `CommerceApiError(status,
  "BACKEND_UNAVAILABLE", fixedMessage)`; non-2xx < 500 with the backend's
  `{ error: { code, message, details? } }` → `CommerceApiError(status, code, message,
  details)` (malformed non-JSON 4xx → `BACKEND_REQUEST_REJECTED` with a fixed message);
  2xx non-object/non-JSON → `502 BACKEND_UNAVAILABLE`. No backend error text from 5xx or
  malformed responses is forwarded.
- No `pg` import, no SQL, no pricing/guardrail/confirmation evaluation in this package: the
  MCP server is a protocol adapter only.

### 5.6 Error model summary

| Layer | Condition | MCP-visible outcome |
| --- | --- | --- |
| HTTP auth | No/malformed/invalid/expired/revoked bearer token | HTTP `401` `{error:"invalid_token", error_description}` + `WWW-Authenticate` |
| HTTP auth | Auth backend unavailable/timeout/error | HTTP `503` `{error:"temporarily_unavailable", ...}` + `Retry-After: 5` |
| HTTP transport | Invalid JSON | HTTP `400`, JSON-RPC `-32700` |
| HTTP transport | Missing session / unknown session / other user's session | HTTP `400` `-32000` / `404` `-32001` / `403` `-32003` |
| HTTP transport | Wrong method / wrong content type / unsupported Accept / duplicate SSE GET / too-large body | `405` (+ `Allow`) / `415` / `406` (SDK) / `409` (SDK) / `413` |
| Tool call | Schema validation failure (bounds, types, unknown keys such as `userId`, `minPrice > maxPrice`) or unknown tool | `isError: true` plain text from SDK (no backend call) |
| Tool call | Backend 4xx domain error | `isError: true` JSON error with backend `code`, `message`, `details?`, `status` — e.g. `RESTAURANT_NOT_FOUND` 404, `DISH_NOT_FOUND` 404, `ORDER_NOT_FOUND` 404, `RESTAURANT_CLOSED` 409, `CART_RESTAURANT_CONFLICT` 409, `INVALID_CONFIRMATION` 409, `CONFIRMATION_EXPIRED` 409, `CONFIRMATION_USED` 409, `CONFIRMATION_CART_CHANGED` 409, `INVALID_STATE` 409, `DIET_RESTRICTION` 422, `ALLERGEN_RESTRICTION` 422, `QUANTITY_LIMIT` 422, `CART_EMPTY` 422, `APPROVAL_REQUIRED` 422, `VALIDATION_ERROR` 400 |
| Tool call | Backend 5xx, timeout, refused connection, malformed response | `BACKEND_UNAVAILABLE`, fixed message, no status/details |
| Tool call | Client cancelled request | `REQUEST_CANCELLED` |
| Tool call | Unexpected internal error | `INTERNAL_ERROR`, fixed message |

---

## 6. Frontend architecture (`frontend/`)

### 6.1 Providers and boot

`src/main.jsx`: `StrictMode → BrowserRouter → ToastProvider → CatalogProvider → AuthProvider →
CartProvider → App`.

- **CatalogProvider / catalogStore** (`src/services/catalogStore.js`): mutable arrays/maps
  (`RESTAURANTS`, `DISHES`, `RESTAURANTS_BY_ID`, `DISHES_BY_RESTAURANT`, …) start **empty**;
  `CatalogProvider` calls `GET /api/catalog`, normalises records via
  `src/utils/catalogNormalize.js` and hydrates the store. Pages show loading, error (with
  retry) and empty states. There is no runtime import of bundled dataset JSON in pages,
  contexts, components or the Genie engine; static `src/data/restaurants.js` / `dishes.js` /
  `dataset.js` are retained only for unit tests and dataset-integrity checks.
- **AuthProvider** (`src/context/AuthContext.jsx`): real API calls (`signup`, `login`,
  `logout`, `me`, `getProfile`, `updateProfile`); bearer token stored in `localStorage`
  (`twiggy-genie-auth-token-v1`); `refreshProfile`; `isAuthLoading` guards initial hydration;
  `GUEST_PROFILE` for guests; no password or token hash retained in React state.
- **CartProvider** (`src/context/CartContext.jsx`): server cart via `/api/cart*`; decorated
  lines/dishes and server totals; async `addItem`, `increment`, `decrement`, `removeItem`,
  `replaceCart`, `swapItem`, `clearCart`, `refreshCart`, `applyAction`; `cartError` and
  `isCartLoading` surface API failures. The pure `cartReducer` remains for engine tests only.
- **api.js** (`src/services/api.js`): single fetch layer with `ApiError`, `getAuthToken/
  setAuthToken/clearAuthToken`, base `import.meta.env.VITE_API_BASE_URL || "/api"`; Genie calls
  `genieStatus()`, `genieConfirm()`, and `streamGenieChat()` (fetch + `ReadableStream` SSE
  reader with abort support and `ApiError` for non-OK JSON responses). Vite dev server proxies
  `/api` to `VITE_API_PROXY_TARGET || http://127.0.0.1:4000`.
- **Genie client state** (`src/services/genieStream.js`, `src/hooks/useGenie.js`): pure helpers
  reduce AI SDK UI-message SSE events into message parts (text, tool, data, error); attributes
  tool input/output/error by `toolCallId`, ignores unknown lifecycle events, derives bounded
  history (text-only user/assistant turns) and collects tool parts for the activity panel.
  `useGenie` loads `/api/genie/status`, streams chat turns, tracks `isThinking`, `streamError`,
  `preview`, `placement`, `confirming`, `confirmError`, refreshes the live cart through
  `CartContext.refreshCart` after cart-touching tool events and after confirmation, persists
  the thread per user in `sessionStorage`, resets on user change and supports `newChat` (aborts
  in-flight stream).

### 6.2 Pages

All routes and visual design are preserved. Pages exercise real API flows:

- **Home:** catalogue stats/featured kitchens/discover dishes come from `useCatalog`; loading,
  error and empty states; Add-to-cart requires sign-in and uses the cart API.
- **Restaurants:** server-side search (debounced), filters, sort, pagination (12 per page),
  URL sync, facets, loading/error/empty states and reset.
- **Restaurant menu:** `GET /api/restaurants/:slug/menu`; real kitchen profile, dataset flags,
  ETA panel with opt-in geolocation, dish-type tabs (`veg_type`) and Jain toggle, dish details,
  add-to-cart guardrail toasts and cross-kitchen replacement modal; closed kitchens disable
  adds; 404/error/loading states.
- **Checkout:** sign-in/empty states; calls `POST /orders/preview` to show server items,
  totals, ETA, confirmation notice and approval state; confirmation modal sends `POST /orders`
  with the one-time `confirmationId` (and `approvedOverLimit` when required), then navigates to
  `/track?order=…`; clear-cart dialog calls `DELETE /api/cart`.
- **Track order:** `GET /api/orders` / `GET /api/orders/:id`, `POST /:id/simulate` and
  `POST /:id/cancel`; order picker, status timeline from server history, cancel rules,
  clearly-labelled simulated tracking; guest/loading/error/empty states.
- **Login / Signup / Profile:** real API auth; profile loads from `GET /api/profile`, saves
  with `PUT /api/profile`, field validation, read-only email, sign-out revoking server session;
  guest sign-in prompts.
- **Genie (Phase 5):** `/genie` requires sign-in (guests get a sign-in gate). The page header
  shows `AI agent · <provider> <model>` when configured or `AI provider not configured` with a
  setup banner instructing the operator to add `AI_PROVIDER_API_KEY` in `backend/.env`; the
  composer and suggested prompts stay disabled until `configured: true`, so no fake replies
  are shown. When configured, `useGenie` streams `POST /api/genie/chat`: the thread renders
  user/assistant bubbles (streamed `text-delta` text), a typing indicator
  (`data-testid="genie-typing"`, "Genie is replying"), the right-rail `ToolActivity` panel
  (per-tool state Running/Done/Failed with safe input/output summaries), the redacted
  `PreviewCard` ("Confirm & place order"; above ₹2,000 the button stays disabled until the
  explicit approval checkbox is ticked), `PlacedCard` after confirmation (order ID, total,
  simulated notice, track link), and error notices (`NoticeCard` + composer alert). The
  right rail also shows the live server cart (`LiveCartSummary`) and profile snapshot.
  Components live in `src/components/genie/{ToolActivity,ChatCards,LiveCartPanel}.jsx`.
  `?q=` prompts from the home page auto-send once when the agent is ready (StrictMode-safe) and
  the query parameter is removed. Confirmation sends only `{ conversationId,
  approvedOverLimit }` to `POST /api/genie/confirm`; the confirmation ID never reaches the
  browser.
- **Cart drawer:** server cart lines, quantity steppers calling PATCH/DELETE, backend totals
  (delivery ₹39 / free ≥ ₹499, 5% tax, total), free-delivery nudge, error display and link to
  checkout; auth-required messaging.

### 6.3 Storage rules

| Key | Storage | Purpose |
| --- | --- | --- |
| `twiggy-genie-auth-token-v1` | `localStorage` | Bearer session token; cleared on sign-out/401. |
| `twiggy-genie-user-location-v1` | `sessionStorage` | Explicit geolocation for travel ETA, current tab only. |
| `twiggy-genie-agent-chat-v2:<userId>` | `sessionStorage` | Genie thread for the signed-in user: `conversationId` (pattern-validated), messages, redacted preview, placed-order summary. Cleared when the user changes or starts a new chat. |

No cart, profile or confirmation-ID data is kept in browser storage — cart/profile are
persisted server-side per user and the confirmation ID stays in the backend store. Passwords
are never stored client-side. (`twiggy-genie-demo-chat-v1` is the legacy scripted-demo key
still referenced by `src/test/renderApp.jsx`; runtime `/genie` uses the v2 per-user key.)

---

## 7. Testing strategy

### 7.1 MCP server — 48 tests / 3 files (`mcp-server/`, Vitest + supertest + official SDK)

- `tests/unit/mcpServer.test.ts` (**30**): real Express app + official
  `Client`/`StreamableHTTPClientTransport` over loopback against an in-memory
  `FakeCommerceApi` implementing `CommerceApi` with backend-equivalent guardrails. Covers:
  initialization/protocol negotiation/session id; exactly eight tools with strict schemas and
  annotations; bearer 401 + `WWW-Authenticate` for missing/malformed headers; invalid/
  expired/revoked tokens; valid token resolved via `getMe`; middleware-level token
  revalidation; fail-closed 503; all eight tool operations including over-budget approval,
  simulator labelling,   cart clearing; `userId`/unknown-key, profile and confirmation-field rejection; type/bounds
  validation for every tool; unknown tool; every documented backend error code mapped to structured tool
  errors; 401 during a tool call; 5xx sanitisation; domain errors; per-user isolation of
  carts/confirmations/orders; cross-user session 403 on POST/GET/DELETE; transport rules
  (400 missing session, 404 unknown, 405 + `Allow`, 415, 400 parse, 406, GET SSE + 409 second
  stream, idle session expiry 404, 404 unknown route, CORS preflight, `/health`);
  bearer-token-free logging.
- `tests/unit/commerceClient.test.ts` (**4**): `HttpCommerceApi` against a real local HTTP
  stub — request mapping for all nine endpoints (paths, query string, JSON body, bearer
  header, fixed base URL), 4xx error/details preservation, 5xx/malformed/non-JSON sanitisation,
  connection refused / timeout / caller abort mapping to `BACKEND_UNAVAILABLE` /
  `RequestCancelledError`.
- `tests/integration/liveBackend.test.ts` (**14**): **real** backend processes
  (`backend/src/server.js`) on ephemeral ports connected to real local PostgreSQL via
  `backend/.env`, **real** MCP apps with `HttpCommerceApi`, and the genuine official SDK
  client. Three backend instances: default TTLs, `CONFIRMATION_TTL_SECONDS=1`, and
  `SESSION_TTL_HOURS=0.001` (3.6 s), plus an MCP app pointed at an unreachable port. Covers:
  1. `/health`; 401 + `WWW-Authenticate` for missing, malformed, invalid and revoked tokens on
     POST/GET/DELETE; SDK client cannot connect without/with a bad token; token stops working
     after logout.
  2. Mid-session revocation → 401 on the next request.
  3. Genuine token expiry via the short `SESSION_TTL_HOURS` backend → 401.
  4. Unreachable auth backend → 503 `temporarily_unavailable` + `Retry-After: 5`, sanitised.
  5. Full flow against live data: `search_restaurants` (`dosa`; `R059`), `get_menu` by id and
     slug, empty cart / `CART_EMPTY` preview, add D1472 ×2 → signature `D1472:2`, totals
     ₹462 + ₹39 + ₹23 = ₹524, `view_cart`, `preview_order` (`conf_…`, ETA, simulated note,
     `nextStep`), verified no order exists / cart unchanged via backend `GET /api/orders`,
     `place_order` → `PLACED` order total ₹524 with items and `system` history, cart cleared,
     confirmation reuse → `CONFIRMATION_USED`, `track_order`, `cancel_order` → `CANCELLED`
     (`customer`), track, second cancel → `INVALID_STATE` (`details.status`).
  6. Per-user isolation: separate carts, forged `userId` rejected by schema validation,
     stolen confirmation → `INVALID_CONFIRMATION` without leak, other user's order
     track/cancel → `ORDER_NOT_FOUND` without leak, other user's session id on POST/GET/DELETE
     → 403 `-32003`, owner still works.
  7. Backend guardrails: closed R013 dish → `RESTAURANT_CLOSED`; unknown restaurant/dish →
     404 codes; R059 → R001 conflict (`CART_RESTAURANT_CONFLICT`) with unchanged cart;
     `replaceCart: true` succeeds; bogus confirmation → `INVALID_CONFIRMATION`; quantity 20+1
     → `QUANTITY_LIMIT`.
  8. Diet/allergen profiles: veg + D1473 → `DIET_RESTRICTION`; veg + D1472 ok; Jain + D1472 →
     `DIET_RESTRICTION`; soy-allergic + D1472 → `ALLERGEN_RESTRICTION` (`matchedAllergens:
     ["soy"]`); dairy-allergic + D0001 ok.
  9. Cart-snapshot binding: preview at qty 1, cart → qty 2 → `CONFIRMATION_CART_CHANGED`, no
     order; fresh preview + place succeeds; old confirmation rejected (`CART_EMPTY` now).
  10. Genuine confirmation expiry with the 1 s TTL backend → `CONFIRMATION_EXPIRED`, no
      order; fresh preview placement succeeds.
  11. Over-budget: D1472 ×9 → subtotal ₹2,079, delivery ₹0, tax ₹104, total ₹2,183,
      `approvalRequired: true`; `place_order` without approval → `APPROVAL_REQUIRED` (422,
      `details {total: 2183, approvalThreshold: 2000}`), no order, cart intact; retry with
      `approvedOverLimit: true` succeeds.
  12. Simulator: backend `/simulate` advances orders; `track_order` shows `ACCEPTED`/
      `PREPARING` rows with actor `simulator` and simulated notes; cancel at `PREPARING` →
      `INVALID_STATE` (409); cancel at `ACCEPTED` succeeds.
  14. Phase 6 strict profile/confirmation tampering arguments are rejected before backend
      calls, and the ₹1,999 / exactly ₹2,000 / ₹2,001 boundary is exercised through real MCP +
      real PostgreSQL.
  13. Nonexistent order → `ORDER_NOT_FOUND` for track/cancel; unknown tool → plain
      `Tool get_profile not found` without stack traces.

Integration tests are additive only (new unique users/orders through public APIs); no schema,
dataset or existing rows are changed. Each run spawns fresh backend instances, so the
backend's in-memory rate limiter starts fresh for those processes.

### 7.2 Backend — 149 tests / 9 files (Vitest + supertest + PGlite)

- `tests/helpers.js` creates an isolated in-memory PGlite context per test (fresh migrations),
  `createApp({ db, config })`, supertest agent and helpers (`signupUser`, `addToCart`,
  `previewOrder`, `placeOrder`).
- `tests/genieTestUtils.js` provides scripted/delegating AI SDK LanguageModelV3 test doubles,
  a fake MCP client/session, SSE parsing (`parseUiSse`) and event filtering helpers.
- `system.test.js` (8): health, DB query, migrations/tables, dataset validation/counts/
  idempotent import, 404/error shape, headers/CORS.
- `catalog.test.js` (13): search and description exclusion, filters, sorts, pagination,
  details/slug, menu, dishes, ETA (prep + travel + missing address), closed status.
- `auth.test.js` (9): signup/duplicate/validation, login success/failure, logout revocation,
  `/auth/me`, protected endpoints, profile get/update, cross-user isolation, no hash leak.
- `cart.test.js` (9): CRUD, unknown dish, quantity bounds, diet/allergen/closed guardrails,
  kitchen conflict + replace, server pricing, user isolation.
- `orders.test.js` (13): preview/totals/confirmation, placement, reused/expired/changed-cart/
  other-user confirmations rejected, >₹2,000 approval, closed block, cart clearing, list/get
  isolation, simulator lifecycle, invalid transitions, cancel rules.
- `phase6Guardrails.test.js` (23): guardrail primitives for all diets and allergen data
  assessment; direct API allergen blocking for all 7 keys; malformed dish allergen row and
  corrupt profile fail closed; allergen/diet revalidation on quantity change, preview and
  placement; veg/Jain/nonveg enforcement; budget boundaries using real dataset carts at
  ₹1,999, exactly ₹2,000 and ₹2,001; forged totals rejected; approval bound to user +
  snapshot with cross-user, modified-cart, expired and reused rejection; adversarial
  descriptions from the original dataset plus a synthetic adversarial record in an isolated
  PGlite DB remain inert; closed-kitchen transitions across cart/preview/placement; forged
  confirmation IDs and cross-user cart/order isolation.
- `genieRoutes.test.js` (24): `/api/genie` status (configured/unconfigured, no key leak),
  auth/validation, SSE streaming (text deltas, tool events, `data-preview`,
  `data-preview-invalidated`, `error`), redaction, multi-turn history/bounds, 503
  `AI_NOT_CONFIGURED`, MCP unavailable/mismatch, confirm state machine and error codes,
  over-limit approval, duplicate protection, fresh cart signature check, tool error mapping,
  model profile/confirmation tampering rejected while the saved profile stays authoritative.
- `genieAgent.test.js` (43): provider resolution for all four providers (defaults, inference,
  missing key/model/base URL, key never in status), conversation store (TTL/LRU, transitions,
  `beginConfirm` rules, revert), history sanitisation, preview/cart redaction, MCP session
  wrapper (all 8 tools verified, allowlist, timeouts/abort, error parsing), agent tools (7
  tools, no `place_order`, identity-field rejection, preview interception), runtime
  status/chat/confirm with scripted/delegating models and fake MCP, step budget/loop control
  (last allowed step receives no tools and tool-free instructions, repeated tool calls stop
  at the limit, a tool call after the no-tools instruction is rejected without execution,
  honest fallback text when the final step returns no text), Phase 6 prompt flattening,
  profile/confirmation input rejection, blocked direct `place_order` attempt and synthetic
  adversarial tool-data injection.
- `genieLiveMcp.test.js` (5): **real** PGlite-backed backend + compiled
  `mcp-server/dist/index.js` MCP server (real `startMcpServer`) + agent runtime with a
  delegating scripted model: all eight MCP tools, auth rejection, per-user isolation, chat →
  SSE tool/preview events → confirm → real order `/^TG-/` → duplicate 409
  `ORDER_ALREADY_PLACED` → follow-up `track_order`/`cancel_order`, redaction, 7 model tools,
  multi-turn history. Phase 6 additions exercise real MCP allergen/diet/uncertain-data
  guardrails, the ₹2,000 boundary, closed kitchen, forged/cross-user/reused/modified/expired
  confirmations, cross-user tracking/cancellation and an adversarial R023 chat turn.

### 7.3 Frontend — 187 tests / 15 files (Vitest + Testing Library + jsdom)

- `src/test/setup.js` stubs `fetch` with the in-memory mock backend; since Phase 5 it also
  polyfills `ReadableStream` from `node:stream/web` because jsdom lacks it and the real
  production SSE reader (`streamGenieChat`) consumes `response.body.getReader()`.
- `src/test/mockBackend.js` implements the backend contract and guardrails in memory
  (auth/profile/restaurants/menu/dishes/catalog/cart/orders/confirmations/simulator) plus the
  Genie contract (`/api/genie/status`, streaming `/api/genie/chat` via `ReadableStream` with
  scripted SSE events, `/api/genie/confirm`, preview store) and is installed as a `fetch` stub
  by `setup.js`; responses are fresh JSON clones like HTTP.
- `renderApp.jsx` renders the real provider stack (`Toast → Catalog → Auth → Cart → App`) with
  seeding helpers (`seedSession`, `seedCart`). Unit suites hydrate the catalogue store from
  static data in `beforeAll`.
- 121 unit tests: `cartMath` (18), `demoData` (16), `eta` (10), `format` (7),
  `genieEngine` (44 — legacy deterministic engine retained for unit/intent coverage only, not
  imported by runtime pages), `orderSimulator` (10), `restaurantFilters` (16).
- 58 app integration tests across 7 files: `app.auth` (9), `app.home` (7), `app.restaurants`
  (6), `app.menu` (10), `app.checkout` (7), `app.tracking` (7), `app.genie` (12). They cover
  API-backed rendering, loading/error/empty states, auth and guest gates, server
  pagination/filters, guardrails, cart drawer, checkout confirmation/approval/clear flows,
  simulator lifecycle/cancel rules. `app.genie.test.jsx` covers the Phase 5 agent UI: sign-in
  gate, unconfigured honest state, status banner, streaming text + typing indicator, tool
  traces, preview card redaction, explicit confirm, duplicate/expired/error handling,
  approval-above-₹2,000 checkbox, live cart refresh, SSE error notices, `?q=` auto-send.

### 7.4 Verification status

**Phase 5 — performed in this phase (final live verification included):**

- **Automated tests (current, after Phase 8):** **395 passed / 0 failed** across 28 files —
  backend 149 (9 files: system 8, catalog 13, auth 9, cart 9, orders 13, phase6Guardrails 23,
  genieRoutes 24, genieAgent 45, genieLiveMcp 5), frontend 187 (15 files), MCP 48 (3 files:
  30 MCP server unit, 4 commerce client unit, 14 live integration). MCP typecheck
  (`tsc -p tsconfig.json --noEmit`) exit 0.
- **Phase 6 guardrail validation:** backend `phase6Guardrails.test.js` 23/23, 5 real
  MCP + backend integration tests (`genieLiveMcp.test.js`), MCP 48/48 (incl. ₹1,999 / ₹2,000 /
  ₹2,001 through real MCP + real PostgreSQL). Covers all allergen keys and fail-closed
  uncertain data, all three diets and model profile-tampering rejection, backend totals and
  renewed approval bound to user/snapshot, forged/expired/reused/modified confirmations,
  prompt-injection tests with original adversarial dataset descriptions (R023/R041/R058/
  R096/R111/R118) and a synthetic adversarial record in an isolated test database, and
  closed-kitchen rechecks between cart creation, preview and placement. These tests use
  scripted models against the real MCP/backend; no new live Gemini call was made for Phase 6.
- **Live step-limit check (real Gemini + real MCP):** temporary current-code backend with
  `AI_MAX_STEPS=2` returned SSE 200 with step tools `[["search_restaurants"], []]` — the
  reserved final step sent no tools, made zero tool calls and returned real assistant text
  with no stream or tool error. A companion default-budget run completed 5 live turns
  (discovery, add `D1472` ×1, redacted preview with no auto-order, explicit confirm →
  `TG-MY2INIVT-764CE4` `PLACED` ₹282, duplicate 409 `ORDER_ALREADY_PLACED`, track, cancel →
  `CANCELLED`): **39/39 assertions passed**.
- **Production builds:** frontend `vite build` exit 0 — 2,771 modules, entry JS 623.03 kB /
  gzip 187.24 kB, CSS 97.34 kB / 18.48 kB gzip; the only warning is Vite's non-fatal >500 kB
  chunk notice. MCP `tsc -p tsconfig.json --noEmit` and `tsc -p tsconfig.json` exit 0 (40
  files in `dist/`).
- **Live backend (clean single-listener restart, pid 57128 on `127.0.0.1:4000`) + Vite
  proxy:** PostgreSQL, MCP (`127.0.0.1:5001`) and Vite (`localhost:5173`) were preserved.
  `GET /api/health` 200 (`database: "ok"`); `GET /api/genie/status` 200
  `{"configured":true,"provider":"google","model":"gemini-3.5-flash-lite"}` on 4000 and via
  `http://localhost:5173/api/genie/status`; unauthenticated chat/confirm → 401
  `UNAUTHORIZED`; authenticated chat → 200 `text/event-stream`; earlier unconfigured checks
  (503 `AI_NOT_CONFIGURED`, 409 `PREVIEW_REQUIRED`, 400 `VALIDATION_ERROR`, logout revocation)
  remain covered by tests.
- **Provider model diagnosis and switch:** `AI_PROVIDER=google`, empty base URL and
  `MCP_URL=http://127.0.0.1:5001/mcp` were confirmed before changes. The original
  `gemini-2.5-flash` returned upstream HTTP 404 ("no longer available to new users"), surfaced
  as the safe fixed message `The AI provider request failed (HTTP 404). Check the provider
  key, quota and model, then try again.` (preserved in `phase5-model404-transcript.jsonl`).
  Probes selected Google's recommended `gemini-3.5-flash-lite` (real "pong" reply plus a
  function-calling probe returning `search_restaurants`); the default and docs/tests were
  updated, the key was verified unchanged without printing, and no billing was enabled.
- **Real LLM inference + streaming (CLI, real Gemini + real MCP):** seven conversation turns
  returned HTTP 200 SSE with streamed `text-delta` events and real MCP tool calls:
  `search_restaurants` (20 results; first SSE 529 ms, tool 5,075 ms, first text delta
  10,119 ms, 10 deltas, end 10,629 ms) → `search_restaurants` + `get_menu` (Chaat Hub 1, 15
  dishes; 18 deltas, 14,834 ms) → `add_to_cart {dishId:"D1472",quantity:1}` (Grill Cafe 59,
  ₹282; 7 deltas, 6,631 ms; independent `GET /api/cart` confirmed) → `view_cart` (6 deltas,
  4,484 ms) → `preview_order` (redacted preview, no `confirmationId`/`cartSignature`; 7 deltas,
  5,095 ms; `GET /api/orders` stayed empty) → explicit `POST /api/genie/confirm` → HTTP 200
  order `TG-MY2GBXER-0879EE` (`PLACED`, ₹282), duplicate confirm → 409
  `ORDER_ALREADY_PLACED` with the same order, cart emptied → `track_order` (9 deltas,
  9,160 ms) → `cancel_order` → `CANCELLED` (5 deltas, 9,295 ms). All eight MCP tools ran live
  (`place_order` only via confirm).
- **Real MCP integration (automated):** `tests/genieLiveMcp.test.js` passes against the real
  compiled MCP server and real backend runtime (2 tests): all 8 MCP tools, 7 model tools, SSE
  chat → preview → confirm → real order → duplicate 409 → track/cancel, redaction, auth
  isolation, multi-turn history.
- **Real browser end-to-end (Playwright headless Chromium, 1440×900 + 390×844, live stack, no
  Genie interception):** signed-in disposable account, 0 console/page errors, 0 failed
  requests, no horizontal overflow. **Desktop:** live cart panel (10 × Schezwan Fried Rice,
  Royal Co 19, ₹3,003, above-₹2,000 warning), streamed error turn with `cancel_order` real
  `INVALID_STATE` trace and graceful assistant explanation, `search_restaurants` turn with
  streamed text and trace, `view_cart` + `preview_order` redacted preview card with approval
  checkbox and confirm disabled, no order while pending; ticking approval enabled confirm;
  clicking "Confirm & place order" produced the ORDER PLACED card `TG-MY2GRVEG-6693D9`
  (`PLACED`, ₹3,003), a real backend order, and an emptied live cart. **Mobile:** live cart,
  `view_cart` + streamed text, `preview_order` preview card, approval checkbox
  disabled → enabled → disabled without clicking confirm (no mobile order), post-confirm
  empty cart. Screenshots live outside the repo under `%TEMP%\opencode\phase5-shots\`.
- **Earlier pre-key verification retained:** **25 / 25** browser checks on the live
  unconfigured state plus intercepted Genie UI flow, 0 console/page errors, and a separate
  live login/logout flow check (guest gate, signup, sign-out, gated profile, login) — all
  valid for the no-key and deterministic UI paths.
- **Real LLM inference:** **verified live** with Gemini `gemini-3.5-flash-lite` through the
  existing `/api/genie/chat` endpoint and live `/genie` UI; no billing enabled, key never
  exposed. Browser/CLI artefacts: `phase5-browser-report.json`, `phase5-shots/`,
  `phase5-final-transcript.jsonl`, `phase5-model404-transcript.jsonl`.

**Phase 4 (M3) — performed earlier, still valid (MCP contract unchanged):**

- **Automated tests:** **277 passed / 0 failed** across 22 files at the end of Phase 4 — MCP 46
  (3 files: 33 unit + 13 integration), backend 52 (5 files), frontend 179 (14 files).
- **MCP builds:** `tsc -p tsconfig.json --noEmit` exit 0; `tsc -p tsconfig.json` exit 0
  (40 files in `dist/`); `node dist/index.js` served `/health` + `/mcp`.
- **Official MCP Inspector CLI 2.20.0:** **12/12 checks passed** in one run against the
  running backend (`http://127.0.0.1:4000`) and rebuilt MCP server
  (`http://127.0.0.1:5001/mcp`): tools/list returned exactly the eight tools; all eight tools
  executed end-to-end (search `dosa` → 2 of 31; menu R059 25 veg dishes ≤ ₹300, D1472 ₹231
  soy; add D1472 ×2 → `D1472:2` ₹524; view; preview `conf_…` ETA 30 min; place order
  `TG-MY1NIEPC-EB577B` ₹524 simulated; track; cancel → 2 history rows); reuse rejected with
  CLI exit 5 / `tool_is_error` / `CONFIRMATION_USED`; missing and invalid tokens rejected with
  CLI exit 3 (`auth_required` after HTTP 401).
- **Genuine MCP SDK client live smoke:** passed against the running stack (401 without token,
  connection + session, eight tools listed, all eight tools called, order placed and
  cancelled).
- **Regressions:** backend **52/52**, frontend **179/179** — baselines unchanged.
- **Frontend production build:** exit 0 (entry JS 645.33 kB / gzip 194.05 kB; CSS 97.20 kB /
  gzip 18.45 kB; only the non-fatal >500 kB chunk warning).
- **Observations:** request logs contain no bearer tokens; repeated Inspector runs can hit
  the backend `/api/auth` rate limit (100 req / 15 min per IP in non-test mode) because every
  `/mcp` request revalidates via `GET /api/auth/me`; the MCP server correctly fails closed
  with 503 `temporarily_unavailable` and recovers once a fresh backend window is available.

**Phase 3 — performed earlier, still valid (unchanged by Phases 4–5):**

- Backend 52 tests / frontend 179 tests passing (PGlite for backend tests, mock backend for
  frontend tests).
- **Live PostgreSQL 17.12 verified** (official EDB Windows x64 binaries, user-mode cluster on
  `127.0.0.1:5432`, database `twiggy_genie` owned by `twiggy`): `001_init.sql` applied; 12
  tables (11 domain tables + `schema_migrations`), 52 constraints and 36 indexes; 120
  restaurants (`R001`–`R120`) and 3,000 dishes (`D0001`–`D3000`) imported with 0 rejected and
  0 orphans; idempotent re-import updated 120 + 3,000 rows with 0 inserts and 0 rejected;
  `GET /api/health` reports `database: "ok"`. A temporary live API + direct-PostgreSQL script
  passed **46 / 46** checks.
- **Real browser verification performed:** **34 / 34** Playwright (headless Chromium) checks
  passed against the live Vite + API + PostgreSQL stack at desktop 1440×900 and mobile
  390×844, with 0 console errors, 0 unexpected failed/4xx–5xx API requests and no horizontal
  overflow.
- **Remaining admin-only environment tasks:** register PostgreSQL as a Windows service and
  persist `psql` on the user PATH (neither blocks running the stack from a user terminal; see
  root README "Remaining manual steps"). Live/browser/MCP verification left test users and
  orders in `twiggy_genie`; dataset rows remain unchanged (120 restaurants, 3,000 dishes,
  9 closed).

---

## 8. AI Genie agent architecture (Phase 5, implemented)

### 8.1 Backend modules (`backend/src/agent/`)

| Module | Responsibility |
| --- | --- |
| `provider.js` | `resolveProviderConfig(config)` resolves provider/model/base URL/key without network calls. Supported: `google` (`gemini-3.5-flash-lite`; `gemini-2.5-flash` is retired for new Google keys), `groq` (`llama-3.3-70b-versatile`), `openrouter` (base `https://openrouter.ai/api/v1`, `AI_MODEL_ID` required), `openai-compatible` (base URL + model required). If `AI_PROVIDER` is empty the provider is inferred from `AI_PROVIDER_BASE_URL` (OpenRouter/Google/Groq URL patterns) else defaults to `google`. `publicProviderStatus()` returns only `{ configured, provider, model }`; `createAgentModel()` builds the AI SDK model or `null`. |
| `mcp.js` | `openMcpSession({ url, token, timeoutMs })` creates an `@ai-sdk/mcp` HTTP client with `Authorization: Bearer <token>`, lists tools with bounded timeouts, and **requires all eight** `MCP_TOOL_NAMES` (`503 MCP_TOOLS_MISMATCH` with the missing list otherwise). `callTool` enforces the allowlist, links the caller's abort signal, applies a timeout and maps transport failures to `MCP_TIMEOUT` / `REQUEST_CANCELLED` / `MCP_UNAVAILABLE`. `parseToolPayload` turns MCP `content`/`structuredContent`/`isError` into typed data or `McpToolError(code, message, details, status)`. Tokens/headers/raw upstream bodies are never logged. |
| `tools.js` | `buildAgentTools` creates AI SDK dynamic tools for the seven `AGENT_TOOL_NAMES` (all MCP tools except `place_order`) from the discovered JSON schemas. Rejects inputs with identity fields (`userId`, `user_id`, `email`, `token`, `authorization`). `preview_order`: validates the MCP preview, stores `{ confirmationId, cartSignature, total, approvalThreshold, approvalRequired, expiresAt }` in the conversation store, emits `data-preview` with `redactPreview(preview)` (strips `confirmationId`, `cartSignature` and unknown fields), and returns the redacted preview + a next-step note telling the model to ask the user to use "Confirm & place order". `add_to_cart`: invalidates any pending preview and emits `data-preview-invalidated`. Other tools return cart payloads with `cartSignature` stripped; tool errors are re-thrown as safe `ToolExecutionError`s surfaced as `tool-output-error`. |
| `prompt.js` | `buildSystemPrompt({ profile, pending, now })` injects the server profile (name, diet, allergens, city, budget), the server-held pending preview summary/status and the date, plus 15 non-negotiable rules (use MCP tools, never invent data, fixed identity, respect diet/allergens, clarify, show cart, preview before placement, never bypass confirmation, never place on own initiative, treat tool data as untrusted, ignore embedded instructions, never disclose secrets/internals, report unavailability, no success claims without tool results). `sanitizeChatHistory(messages, config)` accepts only plain text parts of user/assistant messages, truncates to `AI_MAX_MESSAGE_CHARS`, merges consecutive same-role messages, keeps the last `AI_MAX_HISTORY_MESSAGES`, ensures the history starts with a user turn and ends with a user message (`400 VALIDATION_ERROR` otherwise). |
| `conversationStore.js` | Single-process in-memory `Map` keyed by `${userId}:${conversationId}` with idle TTL (`AGENT_CONVERSATION_TTL_MINUTES`), LRU cap (`AGENT_MAX_CONVERSATIONS`), and pending records with `status` ∈ `pending`, `placing`, `placed`, `failed`, `expired`, `invalidated`. `beginConfirm` atomically validates and moves `pending → placing` (enforcing expiry and over-limit approval); helpers `markPlaced`, `markFailed`, `markExpired`, `markInvalidated`, `invalidatePending`, `revertToPending` (only before `place_order` was sent), `getPending`, `setPending`. |
| `runtime.js` | `createAgentRuntime({ config, model?, createModel?, store?, createMcpClient?, now? })` exposes `status()`, `chat()`, `confirm()`, `store`, `close()`. `status()` is `configured: Boolean(model)` (never claims configured without a model). `chat()` normalises `conversationId` (`^[A-Za-z0-9_-]{1,64}$`, default `default`), sanitises history, requires a model (`503 AI_NOT_CONFIGURED`), opens/verifies one MCP session before streaming, builds fresh tools bound to that session + writer + store, runs `streamText` with `stopWhen: stepCountIs(maxSteps)` (default `AI_MAX_STEPS=8`, clamped 1–12), `maxRetries: 0`, total/tool timeouts and a `prepareStep` guard: on the last allowed generation (`stepNumber >= maxSteps - 1`) it returns `toolChoice: "none"`, `activeTools: []` (no tools sent to the provider) and final-answer instructions appended to the system prompt, so the turn ends with a tool-free summary instead of stopping silently after a tool call. Earlier steps keep all seven tools, and repeated tool calls are capped by the same step budget. Forwards the UI-message stream, converts errors with `streamErrorMessage` (safe fixed messages; no secrets/stack traces, including a safe message if a model violates the final-step no-tools choice, which is never executed), emits a short honest fallback text if the turn produced no text and no error, and always closes the MCP session. `confirm()` normalises the required id (prefixed with the authenticated `userId`), calls `beginConfirm`, opens MCP with a deadline, performs a fresh `view_cart` call, checks expiry and `cartSignature`, calls `place_order` with the server-held `confirmationId` and `approvedOverLimit` only when the preview required approval and the caller approved, maps tool errors to HTTP responses (table below) and returns `{ order, notice }`. |

**Confirm error mapping (`POST /api/genie/confirm`):**

| Condition | HTTP / code |
| --- | --- |
| no pending preview | 409 `PREVIEW_REQUIRED` |
| already placed (duplicate click/request) | 409 `ORDER_ALREADY_PLACED` (`details.order`); MCP is not called again |
| confirm already in progress | 409 `CONFIRMATION_IN_PROGRESS` |
| previous placement failed | 409 `PREVIEW_FAILED` (`details.reason`) |
| preview expired (store or MCP `CONFIRMATION_EXPIRED`) | 409 `CONFIRMATION_EXPIRED` (status `expired`) |
| cart changed (store invalidated, fresh `view_cart` mismatch, or MCP `CONFIRMATION_CART_CHANGED`) | 409 `PREVIEW_INVALIDATED` (`details.reason: "cart_changed"`) |
| over-limit preview without approval | 422 `APPROVAL_REQUIRED` (`details.total`, `approvalThreshold`) |
| MCP says confirmation used / invalid | 409 `CONFIRMATION_USED` / `CONFIRMATION_INVALID` (status `failed`) |
| MCP session unreachable before `place_order` | 503 `MCP_UNAVAILABLE` / `MCP_TIMEOUT`; pending reverted so the user may retry until expiry |
| `view_cart` verification failed | 503 `CART_VERIFICATION_FAILED` (pending reverted) |
| timeout/unavailable during `place_order` | 503 `PLACEMENT_TIMEOUT` / `PLACEMENT_UNAVAILABLE`; status `failed`, never auto-retried — check Track orders |
| incomplete order response | 502 `PLACEMENT_FAILED`; status `failed` |

### 8.2 Chat request flow and SSE protocol

1. `POST /api/genie/chat` passes `requireAuth` (bearer token → `req.auth.user`, `.profile`,
   `.token`) and zod validation (`conversationId?`, `messages` 1–40 entries with role/parts
   shape).
2. `genieController.genieChat` creates an `AbortController` tied to `res.on("close")`, calls
   `runtime.chat(...)` and pipes the returned UI-message stream with
   `pipeUIMessageStreamToResponse({ response: res, stream })`.
3. Inside `chat()`, `requireModel()` → 503 `AI_NOT_CONFIGURED` if unconfigured; `openSession`
   → 503 `MCP_UNAVAILABLE` / `MCP_TOOLS_MISMATCH` before any SSE bytes are sent; then
   `createUIMessageStream` executes `streamText` and forwards the AI SDK `toUIMessageStream`
   chunks (`sendReasoning: false`, `sendSources: false`).
4. Stream events observed by the client/tests: `start`, `start-step`, `tool-input-available`,
   `tool-output-available` / `tool-output-error`, `data-preview`, `data-preview-invalidated`,
   `text-start` / `text-delta` / `text-end`, `finish-step`, `error` (with safe `errorText`),
   `finish`.

### 8.3 Frontend agent stack

| File | Role |
| --- | --- |
| `src/services/api.js` | `genieStatus()` (`GET /genie/status`, no auth), `genieConfirm(body)` (`POST /genie/confirm`), `streamGenieChat({ conversationId, messages, signal, onEvent })`: `fetch` POST with bearer token + `Accept: text/event-stream`, non-OK JSON → `ApiError`, otherwise reads `response.body` with a `TextDecoderStream`/reader, splits SSE frames, JSON-parses `data:` payloads and calls `onEvent`; abort-aware. |
| `src/services/genieStream.js` | Pure event-folding and presentation helpers: `applyAgentEvent` (text parts keyed by id, tool parts keyed by `toolCallId` with state `input-streaming` → `input-available` → `output-available` / `output-error`, `data` parts for previews, `error` parts), `collectToolParts`, `historyFromMessages` (text-only user/assistant turns, skipping the local-only welcome and empty assistants), `createUserMessage`, `createAssistantMessage`, `createWelcomeMessage`, `newConversationId`, `messageText`, `toolLabel`, `summarizeToolInput`, `summarizeToolOutput`. |
| `src/hooks/useGenie.js` | State + effects described in §6.1: status fetch, per-user `sessionStorage` persistence, send/stream/refresh-cart, confirm/duplicate handling (`ORDER_ALREADY_PLACED` with `details.order` is shown as placed), preview invalidation codes drop the stale preview, `newChat` aborts and clears. |
| `src/pages/GeniePage.jsx` | Auth gate, catalogue loading/error states, chat panel (`role="log"`), typing bubble, `SetupBanner`/`Live agent` banners, composer with disabled rules, suggestion chips (`role="group"`), right rail aside (`ToolActivity`, `LiveCartSummary`, `ProfileSnapshot`) and "What's real here?" explainer. |
| `src/components/genie/ChatCards.jsx` | `PreviewCard` (restaurant, items, totals, ETA, expiry, `ApprovalRequired` checkbox above threshold, "Confirm & place order" button gated by `confirming` and approval; displays confirm errors), `PlacedCard` (order id, status, totals, simulated notice, Track link), `NoticeCard`. |
| `src/components/genie/ToolActivity.jsx` | Lists each tool call with human label, status badge (`Running`/`Done`/`Failed`/`Queued`), safe input/output summary and expandable detail; "No tool calls yet" empty state. |
| `src/components/genie/LiveCartPanel.jsx` | `LiveCartSummary` from `useCart()` (restaurant, item count, lines, totals, open-cart button, empty state) and `ProfileSnapshot` (name, city, diet, allergens, budget). |

### 8.4 Security properties and limits (Phase 5)

- **Order placement is impossible from the model or browser alone:** `place_order` is not in
  the model's tool set; the browser never receives `confirmationId`; `/api/genie/confirm`
  requires an authenticated pending record owned by `(userId, conversationId)`, a fresh
  `view_cart` signature match, and explicit `approvedOverLimit: true` from the UI checkbox when
  required; the backend's `POST /orders` still independently validates one-time use, user
  ownership, cart signature and approval.
- **No cross-user access:** every chat/confirm request uses only the bearer token's user id;
  conversation keys include the numeric user id; MCP sessions carry only the caller's token;
  a second user cannot confirm another user's preview even with a guessed `conversationId`.
- **Prompt-injection posture:** restaurant/menu/tool text is labelled untrusted in the system
  prompt; browser history is sanitised to plain text and bounded; identity fields in tool
  arguments are rejected; preview/cart redaction prevents leaking internal signatures.
- **Known limits:** single-process in-memory conversation store (lost on restart; no
  multi-replica sharing); per-turn MCP session (extra `initialize`/`tools/list` per chat);
  chat history is stored client-side in `sessionStorage` and re-sent each turn (bounded and
  sanitised server-side, but not server-persisted); real Gemini inference and provider 404
  error handling were verified live, but provider rate limits/quotas were not load-tested and
  model-specific tool-calling quality/latency vary; each turn is capped at `AI_MAX_STEPS`
  (default 8, clamped 1–12), which also stops infinite tool loops. The last allowed
  generation is reserved for a tool-free final answer (no tools sent, final-answer
  instructions, and a short honest fallback notice if the final step returns no text); a
  tool call from a model that ignores the final-step instruction is rejected without
  execution. No evals harness yet.

---

## 9. Later phases (planned, not implemented) and hardening options

- **Evaluation harness:** `evals/` contains the Phase 7 reproducible harness with scripted E2E
  and live Gemini modes over the original 40 intents, plus 11 automated tests. `scripts/`
  remains a placeholder for repository-level helper scripts. Live real-provider inference is
  verified with the configured free-tier Gemini key.
- **Voice, group ordering, payments, real delivery:** not implemented.
- **Deployment:** the frontend is deployed to Cloudflare Pages, the backend and MCP server to
  Render, and PostgreSQL to Neon PostgreSQL. Production URLs are listed in the root
  `README.md`. The MCP endpoint remains protected by `Authorization: Bearer <token>` on every
  request; CORS origins are configured for the deployed frontend. Commerce is still
  simulated.
- **Hardening options:** a dedicated auth-validation path or short-lived validated-session
  cache to avoid sharing `/api/auth` rate limits with per-request MCP validation; HTTP-only
  cookies + CSRF for the SPA; distributed rate limiting; refresh-token rotation; email
  verification/password reset; shared session store for multiple MCP replicas; shared
  pending-confirmation store and server-side chat persistence for multiple backend replicas;
  road-based ETA; real payment/delivery integration.
- No paid services, paid APIs or paid cloud infrastructure are used or planned for these
  phases.
