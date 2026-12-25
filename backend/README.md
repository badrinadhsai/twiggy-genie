# Twiggy Genie — Backend (Phase 8 deployment: M1 Auth + M2 Commerce API + AI Genie agent + guardrails)

Express 5 + PostgreSQL REST API for Twiggy Genie. It implements the mandatory
**M1 (authentication & profile)** and **M2 (restaurant discovery, menus, cart, order
preview/placement/tracking/cancellation and a clearly labelled order-status simulator)**
requirements, plus the **Phase 5 AI Genie agent runtime** (`/api/genie/*`): a streaming
LLM agent (AI SDK + official `@ai-sdk/mcp`) that acts only through the existing remote MCP
server, keeps the order `confirmationId` server-side, and never gives `place_order` to the
model. The MCP server itself lives in `../mcp-server/`; no payment gateway or real delivery
partner is included. The backend is deployed on Render for the live site, with PostgreSQL on Neon.

> Commerce is simulated. No payment is taken and no real kitchen or rider is contacted.

---

## 1. Requirements

- Node.js **22+** and npm (verified with Node v22.23.4, npm 10.9.9).
- **PostgreSQL** (14+ recommended; created with standard SQL — `GENERATED`/identity style
  integers, JSONB, `TIMESTAMPTZ`, foreign keys, check constraints).
- No paid services, no paid APIs, no cloud infrastructure.

This development machine now has **PostgreSQL 17.12** installed from the official EDB Windows
x64 binaries (user-mode cluster on `127.0.0.1:5432`, database `twiggy_genie` owned by role
`twiggy`), and the setup below has been executed against it. All backend automated tests still
run against an isolated **PGlite** database (`@electric-sql/pglite`), which is the PostgreSQL
engine compiled to WebAssembly. PGlite is a **test-only adapter** — the production server
(`src/server.js`, `scripts/*.js`) always uses the `pg` driver and a `DATABASE_URL`. PostgreSQL
is never silently replaced with SQLite or another database.

---

## 2. Database setup (Windows / PowerShell)

### 2.1 This machine — already installed and configured

- **Binaries:** `%LOCALAPPDATA%\Programs\PostgreSQL\17\pgsql` — PostgreSQL
  **17.12** from the official EDB Windows x64 binaries zip (SHA-256 verified at install time).
  `winget` installation failed because the EDB download URL returned HTTP 403, so the zip was
  extracted instead.
- **Cluster:** `%LOCALAPPDATA%\PostgreSQL\17\data`, listening on
  `127.0.0.1:5432`, encoding UTF-8, password encryption `scram-sha-256`. Log:
  `%LOCALAPPDATA%\PostgreSQL\17\postgres.log`. It runs as a **user-mode process**
  (no Windows service; service registration needs an elevated shell).
- **Role / database:** role `twiggy` owns database `twiggy_genie`. `backend/.env` (gitignored)
  contains `DATABASE_URL` with a generated URL-safe password; the `postgres` superuser
  password is saved only in
  `%LOCALAPPDATA%\PostgreSQL\17\postgres-superuser.pw`. Never commit or print
  either secret.
- **State:** `001_init.sql` applied; dataset imported (120 restaurants, 3,000 dishes) and
  idempotent re-import verified (see §4 results below).

**Start / status / stop the user-mode server** (start without `-Wait` so the command returns
once the server is ready; do not pipe `pg_ctl` output — an inherited pipe can hang a capturing
shell):

```powershell
$pgBin  = "$env:LOCALAPPDATA\Programs\PostgreSQL\17\pgsql\bin"
$pgData = "$env:LOCALAPPDATA\PostgreSQL\17\data"

Start-Process "$pgBin\pg_ctl.exe" -ArgumentList @("start","-D",$pgData,"-l","$env:LOCALAPPDATA\PostgreSQL\17\postgres.log","-w","-t","30") -WindowStyle Hidden
& "$pgBin\pg_isready.exe" -h 127.0.0.1 -p 5432   # → accepting connections

# graceful stop (waits until shutdown completes):
Start-Process "$pgBin\pg_ctl.exe" -ArgumentList @("stop","-D",$pgData,"-m","fast") -WindowStyle Hidden -Wait
```

If the server died uncleanly, remove a stale `postmaster.pid` in the data directory before
restarting. `psql` is not on the persistent user PATH in this sandbox; call
`"$pgBin\psql.exe"` or set `$env:Path += ";$pgBin"` per session.

**Admin-only tasks still to do (optional, require elevation):**

```powershell
# Recommended: install PostgreSQL 17 as a Windows service (elevated shell / official installer):
winget install -e --id PostgreSQL.PostgreSQL.17

# Alternative for the existing cluster (elevated; requires a service account that can read
# and write %LOCALAPPDATA%\PostgreSQL\17\data):
& "$env:LOCALAPPDATA\Programs\PostgreSQL\17\pgsql\bin\pg_ctl.exe" register `
  -N postgresql-x64-17 -D "$env:LOCALAPPDATA\PostgreSQL\17\data" -S auto

# Persist psql on the user PATH (normal PowerShell):
[Environment]::SetEnvironmentVariable(
  "Path",
  [Environment]::GetEnvironmentVariable("Path", "User") + ";$env:LOCALAPPDATA\Programs\PostgreSQL\17\pgsql\bin",
  "User"
)
```

If you install a separate service-managed PostgreSQL 17 cluster, stop the user-mode server
first, update `backend/.env` `DATABASE_URL` for that cluster, create role `twiggy` and database
`twiggy_genie`, and re-run migrations + import (see §2.2).

### 2.2 Clean-machine setup (standard flow)

1. **Install PostgreSQL** (PostgreSQL 17 via elevated winget or the official installer) and
   start the service:

   ```powershell
   winget install -e --id PostgreSQL.PostgreSQL.17
   # Open a new PowerShell window, then add psql to PATH for this session if needed:
   $env:Path += ";C:\Program Files\PostgreSQL\17\bin"
   psql --version
   ```

2. **Create a role and database** (run as the `postgres` superuser):

   ```powershell
   psql -U postgres -c "CREATE USER twiggy WITH PASSWORD 'change-this-password';"
   psql -U postgres -c "CREATE DATABASE twiggy_genie OWNER twiggy;"
   ```

   `npm run db:setup` can also create the database if the configured role has `CREATEDB`;
   pre-creating it as above always works.

3. **Configure environment variables**:

   ```powershell
   cd twiggy-genie
   Copy-Item backend\.env.example backend\.env
   # Edit backend\.env and set DATABASE_URL to match the role/password above.
   ```

   `backend/.env` is the only real environment file; `backend/.env.example` is the single safe
   template (no real credentials). The backend loads `backend/.env` with `dotenv` from its
   working directory, so always start it from inside `backend/`.

   `DATABASE_URL` example:
   `postgres://twiggy:change-this-password@127.0.0.1:5432/twiggy_genie`

4. **Install dependencies, migrate and import the dataset**:

   ```powershell
   npm install
   npm run db:setup     # creates DB if needed + migrations + dataset import
   # Or separately:
   npm run db:migrate
   npm run db:import
   ```

   On this restricted machine `npm run db:setup` exited 1 silently (npm lifecycle
   `spawn EPERM`), so the scripts were run directly and worked:
   `node scripts/setup-db.js`, `node scripts/migrate.js`, `node scripts/import-dataset.js`.

   The importer validates the original `../data/restaurants.json` and
   `../data/dishes.json`, upserts 120 restaurants and 3,000 dishes in one transaction, never
   edits the dataset files, keeps duplicate names when IDs differ, and reports
   inserted / updated / rejected counts and foreign-key verification. Re-running it is safe
   (upsert by original ID).

5. **Start the API**:

   ```powershell
   npm start             # http://127.0.0.1:4000
   # or directly if npm scripts are blocked:
   node src/server.js
   ```

6. **Start the frontend** (in a second terminal):

   ```powershell
   cd twiggy-genie\frontend
   npm install
   npm run dev           # http://localhost:5173  (Vite proxies /api to 127.0.0.1:4000)
   ```

   If npm lifecycle scripts fail with `spawn EPERM` on a restricted Windows machine, invoke
   the tools directly from the relevant folder:
   `node node_modules/vitest/vitest.mjs run`, `node src/server.js`,
   `node node_modules/vite/bin/vite.js --port 5173 --strictPort`.

Health check: `GET http://127.0.0.1:4000/api/health` (reports `database: "ok"` when the
database responds; also reachable through Vite at `http://localhost:5173/api/health`).

---

## 3. Environment variables

**There is one actual environment file: `backend/.env`** (gitignored). It holds every backend
secret and runtime setting — `DATABASE_URL`, `AI_PROVIDER_API_KEY` and all other variables
below. The backend loads it with `dotenv` from its working directory, so always start the
server from inside `backend/` (`node src/server.js` / `npm start`).

For a fresh installation, copy the single safe template into place from the repository root:

```powershell
cd twiggy-genie
Copy-Item backend\.env.example backend\.env
```

- `backend/.env.example` is the only environment template in the project and contains no real
  credentials (`DATABASE_URL` is a placeholder; `AI_PROVIDER_API_KEY` is empty).
- **Never commit `backend/.env`.** Root `.gitignore` ignores `.env` and `.env.*`; only the
  `.env.example` template is meant to be tracked.
- **Gemini / AI provider configuration belongs only in `backend/.env`.** Never put API keys in
  a template, doc, chat message, MCP configuration or frontend file.
- **No other env files exist or are needed:** there is no root `.env`, and the frontend and
  MCP server use built-in defaults (no `frontend/.env` or `mcp-server/.env` required).
- **Restart the backend after any change to `backend/.env`:** stop the process listening on
  port 4000 and start it again from `backend/` (`node src/server.js` or `npm start`).
  Environment values are read only at process start.

On this machine `backend/.env` already exists with the preserved local values, including the
generated local DB password inside `DATABASE_URL` (never replaced with a placeholder). It lists
all 21 variables: the 9 core settings and the 12 Phase 5 settings below.

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | Runtime mode (`test` disables verbose behaviour where relevant). |
| `PORT` | `4000` | API listen port. |
| `HOST` | `127.0.0.1` | Bind address in `src/server.js`. |
| `DATABASE_URL` | *(required)* | PostgreSQL connection string. Server exits with setup instructions if missing/unreachable. |
| `CORS_ORIGIN` | `http://localhost:5173` | Comma-separated allowed browser origins. |
| `SESSION_TTL_HOURS` | `168` | Bearer session lifetime (7 days). |
| `CONFIRMATION_TTL_SECONDS` | `600` | One-time order confirmation lifetime (10 minutes). |
| `TRAVEL_SPEED_KMH` | `20` | Assumed average travel speed for the Haversine ETA. |
| `LOG_REQUESTS` | `true` | Set `false` to silence request logs. |

Phase 5 — AI Genie agent variables (all optional; secrets stay in `backend/.env` only):

| Variable | Default | Purpose |
| --- | --- | --- |
| `MCP_URL` | `http://127.0.0.1:5001/mcp` | Streamable HTTP MCP endpoint the agent connects to as a client. Must expose all eight tools. |
| `MCP_TIMEOUT_MS` | `8000` | Per-request MCP connect/list/call timeout (500–60000 ms). |
| `AI_PROVIDER` | inferred (`google` if no base URL) | `google`, `groq`, `openrouter` or `openai-compatible`. |
| `AI_PROVIDER_API_KEY` | *(empty)* | Provider key, read only by the backend. Empty ⇒ `configured: false`, chat returns 503 `AI_NOT_CONFIGURED`; never returned by the API. |
| `AI_PROVIDER_BASE_URL` | provider default | Optional custom base URL (e.g. `https://openrouter.ai/api/v1`). |
| `AI_MODEL_ID` | `gemini-3.5-flash-lite` (google), `llama-3.3-70b-versatile` (groq) | Model override; **required** for `openrouter` and `openai-compatible`. `gemini-2.5-flash` is retired for new Google keys (upstream 404). |
| `AI_MAX_STEPS` | `8` | Max LLM/tool steps per chat turn (1–12); also caps repeated tool calls. The final allowed generation is reserved for a tool-free summary reply (the provider receives no tools and `toolChoice: "none"`), so 8 permits up to 7 tool-call steps; 1 permits no tool calls. |
| `AI_MAX_HISTORY_MESSAGES` | `16` | Max sanitised history messages forwarded to the model (1–40). |
| `AI_MAX_MESSAGE_CHARS` | `2000` | Max characters per history message (100–8000). |
| `AI_STREAM_TIMEOUT_MS` | `60000` | Overall model-stream timeout (1000–180000 ms). |
| `AGENT_CONVERSATION_TTL_MINUTES` | `60` | Idle TTL for the in-memory pending-confirmation store (1–1440). |
| `AGENT_MAX_CONVERSATIONS` | `500` | Max conversations kept in that store (LRU, 1–5000). |

**Free-tier provider setup (no billing required):**

| Provider | `AI_PROVIDER` | Key from | Default model / notes |
| --- | --- | --- | --- |
| Google AI Studio | `google` | <https://aistudio.google.com/apikey> | `gemini-3.5-flash-lite` (default; `gemini-2.5-flash` is retired for new keys). |
| Groq | `groq` | <https://console.groq.com/keys> | `llama-3.3-70b-versatile` (default). |
| OpenRouter | `openrouter` | <https://openrouter.ai/keys> | Base URL defaults to `https://openrouter.ai/api/v1`; `AI_MODEL_ID` is **required** (choose a free model id). |
| Any OpenAI-compatible API | `openai-compatible` | provider-specific | Both `AI_PROVIDER_BASE_URL` and `AI_MODEL_ID` are required. |

Set the key (and optionally provider/model) in `backend/.env`, then **restart the backend**.
Never commit a real key, paste it into chat, put it in a template, or put it in frontend
configuration. The template `backend/.env.example` leaves `AI_PROVIDER_API_KEY` empty. On
this machine a free-tier Gemini key is configured only in the gitignored `backend/.env`, so
`GET /api/genie/status` honestly reports
`{"configured":true,"provider":"google","model":"gemini-3.5-flash-lite"}`; real Gemini
inference, SSE streaming, MCP tool calls, preview and explicit order confirmation were
verified live (the previous `gemini-2.5-flash` default returned upstream HTTP 404 and was
replaced). With no key set, the endpoint reports `configured:false` and chat returns 503
`AI_NOT_CONFIGURED`.

Frontend (no environment file required): the SPA defaults to the relative `/api` base path,
which the Vite dev server proxies to `http://127.0.0.1:4000`. Optional non-secret overrides
(`VITE_*` only — never the Gemini key or any backend secret):

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `/api` | API base path/URL used by the SPA service layer. |
| `VITE_API_PROXY_TARGET` | `http://127.0.0.1:4000` | Dev-server proxy target for `/api` (read by `frontend/vite.config.js` from the process environment when starting Vite). |

MCP server (no environment file required): built-in defaults match this backend
(`MCP_BACKEND_URL=http://127.0.0.1:4000`, `MCP_PORT=5001`, `MCP_PATH=/mcp`). Optional MCP
overrides are listed in [`../mcp-server/README.md`](../mcp-server/README.md); never put DB
credentials, backend keys or user tokens in MCP configuration.

---

## 4. Architecture

```text
backend/
├── migrations/001_init.sql        PostgreSQL schema (tables, constraints, indexes)
├── scripts/
│   ├── setup-db.js                ensure DB + migrate + import
│   ├── migrate.js                 apply pending migrations
│   └── import-dataset.js          validated, repeatable dataset import + report
├── src/
│   ├── app.js                     Express app (helmet, CORS, JSON limit, rate limit, logging, routes, 404, errors)
│   ├── server.js                  PostgreSQL connection check + HTTP listener + graceful shutdown
│   ├── config/env.js              env loading + pricing constants + dataset path
│   ├── database/
│   │   ├── index.js / pgDatabase.js       pg Pool adapter + transaction helper
│   │   ├── pgliteDatabase.js              test-only in-memory PostgreSQL adapter
│   │   ├── migrations.js / migrate.js     migration runner (schema_migrations table)
│   ├── middleware/                auth bearer check, zod validation, error handler, request logger
│   ├── routes/                    thin Express routers per resource (+ genieRoutes.js: /api/genie/*)
│   ├── controllers/               request parsing/status codes only (+ genieController.js streaming/confirm)
│   ├── services/                  auth, cart, orders, restaurants, dataset import (business logic)
│   ├── agent/                     Phase 5 AI Genie agent runtime:
│   │   ├── runtime.js             chat stream orchestration, status, confirm state machine
│   │   ├── provider.js            free-tier provider resolution (google/groq/openrouter/openai-compatible)
│   │   ├── mcp.js                 @ai-sdk/mcp client wrapper; verifies all 8 tools; allowlist + timeouts
│   │   ├── tools.js               7 LLM tools (never place_order); preview redaction + server-held id
│   │   ├── prompt.js              system prompt + bounded/untrusted history sanitisation
│   │   └── conversationStore.js   in-memory TTL/LRU store for pending confirmations (single process)
│   ├── validators/schemas.js      zod schemas for bodies/queries/params (+ genie chat/confirm schemas)
│   └── utils/                     password hashing, tokens, pricing, ETA, guardrails, allergens, errors, serializers, slug
└── tests/                         Vitest + supertest + PGlite integration tests (+ Genie agent/routes/live-MCP tests)
```

Request flow: `route → validate (zod) → requireAuth → controller → service → database`.
Genie chat flow: `POST /api/genie/chat → requireAuth → validate → runtime.chat → AI SDK streamText
→ 7 MCP-backed tools → openMcpSession (Bearer token forwarded) → MCP server → Commerce API`.
`POST /api/genie/confirm` calls `runtime.confirm`, which checks the server-held pending record
and fresh cart signature, then calls MCP `place_order` directly (never through the model).
Routes contain no business logic. Errors use one shape:
`{ "error": { "code": "…", "message": "…", "details"?: … } }`.
Security middleware: `helmet` headers, CORS allow-list, `express.json({ limit: "100kb" })`,
rate limiting on auth endpoints, parameterized SQL everywhere, request logging.
Restaurant descriptions are stored and rendered as inert text only — never searched,
interpreted or used as instructions (prompt-injection defence).

### Database tables (migration `001_init.sql`)

1. `users` — id, email (unique, lower-case), password_hash, timestamps.
2. `user_profiles` — one row per user: name, city, address, diet (`veg`/`nonveg`/`jain`), allergens (text[]/json), budget, timestamps.
3. `sessions` — user_id, token_hash (unique SHA-256), created_at, expires_at, revoked_at.
4. `restaurants` — original `R###` id, name, city, cuisine, rating, price_band, is_open, open/close times, lat/lng, veg count, description, etc.
5. `dishes` — original `D####` id, restaurant_id FK, name, price (integer INR), veg_type, jain_friendly, allergens, spice_level, prep_minutes, rating etc.
6. `carts` — one active cart per user (unique user_id).
7. `cart_items` — cart_id FK, dish_id FK, quantity (check 1–20), unique (cart_id, dish_id).
8. `order_confirmations` — unique confirmation ID, user_id, cart signature, quoted totals, expires_at, used_at.
9. `orders` — user_id, restaurant_id, status, subtotal, delivery_fee, taxes, total, ETA snapshot, delivery address, timestamps.
10. `order_items` — order_id FK, dish_id, name/price/quantity/line-total snapshot, diet/allergen snapshot.
11. `order_status_history` — order_id FK, status, note, actor, created_at (full lifecycle timeline).

Additional tables: `schema_migrations` (migration tracking). Indexes cover sessions, restaurant
filters, dish lookups/filters, carts, cart items, confirmations, orders, order items and
history. Foreign keys and unique/check constraints enforce integrity.

### Migrations and import results (verified on PostgreSQL 17.12)

- Database `twiggy_genie` owned by `twiggy` on `127.0.0.1:5432`; `SELECT version()` reports
  PostgreSQL 17.12; the app role connects successfully and can create in `public`.
- `001_init.sql` applied and recorded in `schema_migrations`; **12 tables** (11 domain tables +
  `schema_migrations`), **52 constraints** (primary/foreign/unique/check), **36 indexes**.
- First run of `node scripts/setup-db.js`: `Database twiggy_genie already exists. Migrations
  applied: 001_init.sql`; `Imported restaurants: 120 (inserted 120, updated 0, rejected 0)`;
  `Imported dishes: 3000 (inserted 3000, updated 0, rejected 0)`.
- Idempotent re-import via `node scripts/import-dataset.js`: restaurants inserted 0 / updated
  120 / rejected 0; dishes inserted 0 / updated 3000 / rejected 0; 0 orphan dishes; 120 unique
  restaurant slugs.
- Direct `psql` checks: 120 restaurants (`R001`–`R120`), 3,000 dishes (`D0001`–`D3000`),
  every restaurant has 25 dishes, 0 orphans; veg / non-veg / egg = 2,032 / 775 / 193;
  Jain-friendly = 768; 9 closed restaurants; `R059`/`D1472` match the dataset; duplicate dish
  names remain separate IDs (`D1452`, `D1453`, `D1456` "Egg Fried Rice").
- On this restricted machine `npm run db:setup` exited 1 silently (npm lifecycle issue);
  invoking the scripts with `node` directly worked. The migration runner, schema and importer
  are also covered by the automated PGlite test suite.

---

## 5. API reference

Base path: `/api`. JSON in/out. Protected endpoints require `Authorization: Bearer <token>`.
All carts, confirmations, orders and profiles are scoped to the authenticated user; IDs are
never accepted from the client to select another user's data.

### Health

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/health` | Service + DB health (`SELECT 1`). |

### M1 — Auth & profile

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| POST | `/api/auth/signup` | — | `{ name, email, password, city? }`. Validates, rejects duplicates (409 `EMAIL_EXISTS`), hashes password with scrypt, creates user + profile, returns `{ token, user, profile }`. |
| POST | `/api/auth/login` | — | `{ email, password }`. Verifies hash, returns `{ token, user, profile }`; invalid credentials → 401 without leaking which field failed. |
| POST | `/api/auth/logout` | Bearer | Revokes the current session token (idempotent). |
| GET | `/api/auth/me` | Bearer | Returns `{ user, profile }` for the token owner. |
| GET | `/api/profile` | Bearer | Returns the authenticated user's profile. |
| PUT | `/api/profile` | Bearer | Updates name, city, address, diet, allergens, budget. Email is not editable and password hashes are never returned. |

Passwords: Node `crypto.scrypt` with per-password salt, stored as
`scrypt$N$r$p$salt$hash`. Tokens: 32 random bytes (hex) returned once; only the SHA-256 hash
is stored in `sessions`; expiry is checked on every request. No password hash or secret is
ever returned in API responses.

### M2 — Restaurants, menus and dishes

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/api/restaurants` | — | Search & filter: `q`, `city`, `cuisine`, `vegFriendly`, `status=open|closed`, `minRating`, `priceBand=1|2|3`, `sort=recommended|rating|eta|price_low|price_high|name`, `page`, `limit` (max 50). Returns `{ data, pagination, facets }`. Search covers name/city/cuisine/dish name — never descriptions. |
| GET | `/api/restaurants/:idOrSlug` | — | Restaurant details (accepts original `R###` ID or generated slug). |
| GET | `/api/restaurants/:idOrSlug/menu` | — | Restaurant + all dishes from the dataset (no invented categories). |
| GET | `/api/dishes` | — | Dish listing with `q`, `vegType`, `jainFriendly`, `maxPrice`, pagination. |
| GET | `/api/dishes/:id` | — | Dish details + owning restaurant. |
| GET | `/api/catalog` | — | Read-only catalogue snapshot used by the frontend for catalogue context, prompt suggestions and the legacy in-browser helpers (all restaurants/dishes). |

ETA everywhere is `preparation time + estimated travel time`: prep is the longest
`prep_minutes` among the ordered dishes; travel is Haversine distance from the restaurant's
dataset coordinates to the customer's shared location at an assumed 20 km/h (no live
traffic). Without a shared location the API reports prep time plus a clear “needs address”
message; it never guesses a location.

### M2 — Cart (authenticated, server-persisted)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/cart` | Cart with decorated items, restaurant, server totals and signature. |
| POST | `/api/cart/items` | `{ dishId, quantity, replaceCart? }`. Rejects unknown dishes (404), out-of-range quantities (400/422), closed restaurants (409 `RESTAURANT_CLOSED`), diet/allergen violations (422), and cross-kitchen additions unless `replaceCart: true` (409 `CART_RESTAURANT_CONFLICT`). |
| PATCH | `/api/cart/items/:itemId` | `{ quantity }` (1–20). Only the owner's cart item. |
| DELETE | `/api/cart/items/:itemId` | Removes one line. |
| DELETE | `/api/cart` | Clears the cart. |

Prices always come from the database by `dishId`; frontend-supplied prices are ignored.
Billing: delivery fee ₹39, free for subtotal ≥ ₹499; 5% tax rounded to the nearest rupee;
total = subtotal + delivery + tax.

### M2 — Orders & simulator

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/api/orders/preview` | `{ location?: { lat, lng } }`. Validates cart against profile guardrails and restaurant availability, returns items, restaurant, ETA, server totals, `approvalRequired` (total > ₹2,000), and a one-time `confirmationId` with `expiresAt`. |
| POST | `/api/orders` | `{ confirmationId, approvedOverLimit?: true, location? }`. Rejects missing/unknown/expired/reused/other-user confirmations and changed-cart confirmations. Totals over ₹2,000 additionally require `approvedOverLimit: true` (else 422 `APPROVAL_REQUIRED`). Inside a transaction: re-checks guardrails/availability, consumes the confirmation, creates order + items + `PLACED` history row, and clears the cart only on success. |
| GET | `/api/orders` | Authenticated user's orders, newest first. |
| GET | `/api/orders/:id` | Owner only (404 for other users' orders). Includes items and `statusHistory`. |
| POST | `/api/orders/:id/cancel` | Only owner and only while status is `PLACED` or `ACCEPTED`; records history. |
| POST | `/api/orders/:id/simulate` | Controlled simulator advancing exactly one step along `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`; rejects invalid transitions (409 `INVALID_STATE`). Clearly labelled simulated; no real delivery partner. |

Confirmation IDs are unique, random, expiring (default 600 s), bound to the authenticated
user, the exact cart snapshot signature and quoted total, and consumed transactionally so
they can never be reused. MCP `preview_order` / `place_order` and the Phase 5 Genie agent
reuse this mechanism unchanged.

### Phase 5 — AI Genie agent (`/api/genie/*`)

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/api/genie/status` | — | Public, non-secret provider status `{ configured, provider, model }`. Never includes the key or base URL. On this machine: `{"configured":true,"provider":"google","model":"gemini-3.5-flash-lite"}`. Without `AI_PROVIDER_API_KEY`: `{"configured":false,"provider":"google","model":"gemini-3.5-flash-lite"}`. |
| POST | `/api/genie/chat` | Bearer | `{ conversationId?, messages: [{ role: "user" \| "assistant", parts: [{ type: "text", text }] }] }`. Returns an AI SDK UI-message stream (`text/event-stream`). Returns 503 `AI_NOT_CONFIGURED` when no model is configured, 503 `MCP_UNAVAILABLE` / `MCP_TOOLS_MISMATCH` when the MCP server cannot be verified, and 400 `VALIDATION_ERROR` for invalid/oversized history. Opens one authenticated MCP session per request using the caller's bearer token and closes it when the stream ends, errors or is aborted. |
| POST | `/api/genie/confirm` | Bearer | `{ conversationId, approvedOverLimit?: boolean }`. Places the pending preview after the user's explicit click in the UI. Never accepts a `confirmationId` from the browser. Returns `{ order, notice }`. |

**Chat stream contents.** SSE UI-message events: `start`, `start-step`,
`tool-input-available` / `tool-output-available` / `tool-output-error` (per MCP tool call),
`data-preview` (redacted order preview), `data-preview-invalidated` (cart changed after a
preview), `text-start` / `text-delta` / `text-end`, `finish-step`, `error` (safe user-facing
message), `finish`.

**Agent tools and redaction.** The model receives exactly seven MCP tools —
`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `track_order`,
`cancel_order` — built from the live MCP `tools/list` definitions. `place_order` is never
given to the model. Tool inputs containing identity fields (`userId`, `user_id`, `email`,
`token`, `authorization`) are rejected. `preview_order`'s `confirmationId` and `cartSignature`
are stripped before the model or browser sees anything; the full preview is stored in the
in-memory conversation store keyed by `(userId, conversationId)` (TTL/LRU bounded,
single-process) and a `data-preview` event carries only the redacted preview (`expiresAt`,
restaurant summary, items, totals, `approvalRequired`, ETA, simulated note). `cartSignature`
is also stripped from cart tool payloads. A successful `add_to_cart` invalidates any pending
preview for that conversation (`data-preview-invalidated`).

**Confirmation state machine (`POST /api/genie/confirm`).** Per `(userId, conversationId)`
the pending preview moves `pending → placing → placed | failed | pending` (reverted when the
failure happened before `place_order` was sent), or is marked `expired` / `invalidated`.
`beginConfirm` atomically checks: no preview → 409 `PREVIEW_REQUIRED`; already placed → 409
`ORDER_ALREADY_PLACED` with `{ order }`; in progress → 409 `CONFIRMATION_IN_PROGRESS`;
failed → 409 `PREVIEW_FAILED`; expired → 409 `CONFIRMATION_EXPIRED`; invalidated → 409
`PREVIEW_INVALIDATED` `{ reason: "cart_changed" }`; over-limit without approval → 422
`APPROVAL_REQUIRED`. While `placing`, the agent opens an MCP session, performs a fresh
`view_cart` call and compares its `cartSignature` with the preview (mismatch → 409
`PREVIEW_INVALIDATED`), checks expiry, then calls MCP `place_order` with the server-held
`confirmationId` and `approvedOverLimit: true` only when the preview required approval and
the client sent `approvedOverLimit: true`. MCP errors map to safe HTTP codes
(`CONFIRMATION_EXPIRED`, `CONFIRMATION_USED`, `CONFIRMATION_INVALID`, `PREVIEW_INVALIDATED`,
`APPROVAL_REQUIRED`, 503 `PLACEMENT_TIMEOUT` / `PLACEMENT_UNAVAILABLE` — never silently
retried after an uncertain placement). A repeated confirm after success returns 409
`ORDER_ALREADY_PLACED` with the placed order and never calls MCP again.

**Security posture.** `requireAuth` + zod validation on chat/confirm; system prompt fixes the
user's identity from the server session and forbids inventing data, bypassing confirmation or
following instructions embedded in tool data; browser history is untrusted and sanitised
(plain user/assistant text only, bounded by `AI_MAX_HISTORY_MESSAGES` /
`AI_MAX_MESSAGE_CHARS`, consecutive same-role messages merged); stream errors are mapped to
fixed safe messages; API keys, bearer tokens and confirmation IDs are never logged or placed
in any response.

### Guardrails (all enforced server-side)

- **Diet**: `veg` users cannot add or order non-veg or egg dishes; `jain` users only receive
  dishes with `veg_type = 'veg'` **and** `jain_friendly = true`; `nonveg` users may order any
  permitted dish. Never inferred from dish names — only explicit dataset fields in
  `utils/guardrails.js` (`dietAllowsDish` / `assertDishAllowedForProfile`). Checked when
  adding a dish, when changing a cart item's quantity (`cartService.updateItem`), and again in
  `loadValidatedCart` before preview and placement (`DIET_RESTRICTION`). The profile is read
  from PostgreSQL on each check; the model has no profile tool, `agent/tools.js` rejects
  model-supplied `diet`, `allergens`, `profile`, `budget`, `role` or `isAdmin` tool input
  (`PROFILE_CHANGE_NOT_ALLOWED`), and profile changes require the authenticated strict
  `PUT /api/profile` route.
- **Allergens**: declared profile allergens are normalised (lowercase/trim/underscore) and
  matched against structured dish allergen data on add, quantity change and again before
  preview/placement; violations return `ALLERGEN_RESTRICTION` with matched allergens.
  Missing, non-array or unrecognised dish allergen data (or an unrecognised saved profile
  allergen) fails closed for allergen profiles rather than treating the dish as safe
  (`reason: "uncertain_dish_allergen_data"` or `"unknown_profile_allergen"`); a known empty
  array remains a valid allergen-free dish.
- **Budget approval**: the backend always recomputes subtotal, delivery fee (₹39 below ₹499,
  free at ≥ ₹499), 5% rounded tax and total from database prices; client-supplied prices or
  totals are rejected by strict schemas. Total strictly greater than ₹2,000 (₹2,000 exactly is
  allowed) requires renewed explicit `approvedOverLimit: true` at placement. Approval is bound
  to the authenticated user and the exact cart snapshot; changed-cart, expired, reused and
  cross-user confirmations are rejected.
- **Closed restaurants**: `is_open = false` blocks adding items, changing cart quantities,
  preview and placement (`RESTAURANT_CLOSED`). Availability is re-read from PostgreSQL on
  every check; a status previously sent to the frontend is never trusted.
- **Prompt-injection protection**: restaurant descriptions and menu text are inert data,
  never searched, never executed and never treated as system instructions. `agent/prompt.js`
  includes explicit untrusted-data and ignore-embedded-instruction rules and flattens profile
  fields to single lines; `sanitizeChatHistory` drops system/tool parts; `agent/tools.js`
  rejects identity, profile and confirmation input from the model; secrets, tokens and
  confirmation IDs never appear in prompts, streams, logs or errors.
- **Order abuse protection**: `place_order` is withheld from the model (`AGENT_TOOL_NAMES`
  excludes it, so a model attempt becomes a `tool-input-error` before MCP); the confirm route
  accepts no confirmation ID from the client, stores pending previews per
  `(userId, conversationId)` and verifies a fresh MCP `view_cart` signature before placing.
  Database confirmation rows enforce user ownership, expiry, single use under `FOR UPDATE`,
  exact cart signature and quoted total, plus explicit over-limit approval.
- **Per-user isolation**: every cart, profile, confirmation, order, cancel, simulate and
  tracking query filters by the authenticated user's ID.

Phase 6 test evidence lives in `tests/phase6Guardrails.test.js` (direct API + unit),
`tests/genieAgent.test.js` / `tests/genieRoutes.test.js` (agent/model hardening),
`tests/genieLiveMcp.test.js` (real MCP over HTTP against the real backend) and the
`mcp-server` unit/integration suites.

### Error codes

`VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `FORBIDDEN`/not-found (404), `EMAIL_EXISTS`,
`INVALID_CONFIRMATION`, `CONFIRMATION_USED`, `CONFIRMATION_EXPIRED`,
`CONFIRMATION_CART_CHANGED`, `RESTAURANT_CLOSED`, `CART_RESTAURANT_CONFLICT`, `INVALID_STATE`
(409), `APPROVAL_REQUIRED`, `DIET_RESTRICTION`, `ALLERGEN_RESTRICTION`, `CART_EMPTY`,
`QUANTITY_LIMIT` (422), plus 429 on auth rate limit.

---

## 6. Tests

```powershell
cd twiggy-genie\backend
node node_modules/vitest/vitest.mjs run     # or: npm test
```

Verified result (Phase 8): **9 test files, 149 tests passed, 0 failed** (Vitest 5 + supertest,
isolated PGlite PostgreSQL per test context, real `data/` files imported in tests):

| File | Tests | Coverage |
| --- | ---: | --- |
| `tests/system.test.js` | 8 | Health, database connection, migrations, dataset import validation/counts/idempotency, API 404/error shape, security headers/CORS. |
| `tests/catalog.test.js` | 13 | Restaurant search (including description exclusion), every filter, sorting, pagination, details/slug, menu, dish lookup, ETA prep/travel, closed state. |
| `tests/auth.test.js` | 9 | Signup, duplicate email, validation, login success/failure, logout revocation, `/me`, protected endpoints, profile get/update, sibling-user isolation, no password hash leak. |
| `tests/cart.test.js` | 9 | Add/update/remove/clear, unknown dish, quantity bounds, diet/allergen/closed guardrails, cross-kitchen conflict and explicit replace, server-side pricing, per-user cart isolation. |
| `tests/orders.test.js` | 13 | Preview totals/ETA/confirmation, placement with valid confirmation, reused/expired/changed-cart/other-user confirmations rejected, approval > ₹2,000, closed kitchen block, cart clearing, list/get isolation, lifecycle simulator, invalid transitions, cancel rules. |
| `tests/phase6Guardrails.test.js` | 23 | Guardrail primitives (all diets, allergen assessment incl. missing/uncertain data); direct API allergen tests for all 7 keys plus malformed DB row and corrupt profile fail-closed; allergen/diet revalidation on quantity changes and placement; veg/Jain/nonveg enforcement; budget boundary via real dataset carts at ₹1,999, exactly ₹2,000 and ₹2,001; forged client totals rejected; approval bound to user + cart snapshot with cross-user, modified-cart, expired and reused rejection; original adversarial dataset descriptions inert + synthetic adversarial record in an isolated test DB; closed-kitchen status changes across cart/preview/placement; forged confirmation IDs and cross-user cart/order isolation. |
| `tests/genieRoutes.test.js` | 24 | `/api/genie/status` (configured/unconfigured, never leaks key), auth/validation on chat & confirm, streaming SSE (text deltas, tool traces, `data-preview`, `data-preview-invalidated`, error events), redaction (no `confirmationId`/`cartSignature`), multi-turn history, bounded history, 503 `AI_NOT_CONFIGURED`, MCP unavailable/mismatch, confirm flow and all state-machine error codes, over-limit approval, duplicate protection, fresh cart check, MCP tool error mapping, Phase 6 model-supplied profile/confirmation fields rejected (`PROFILE_CHANGE_NOT_ALLOWED`, `CONFIRMATION_NOT_ALLOWED`) while the saved profile stays authoritative. |
| `tests/genieAgent.test.js` | 43 | Provider resolution (google/groq/openrouter/openai-compatible, defaults, inference, key never exposed), conversation store (TTL, LRU, transitions, `beginConfirm` rules), history sanitisation, prompt/redaction, `openMcpSession` (all 8 tools verified, allowlist, timeout/abort, error parsing, tool payload redaction), `buildAgentTools` (7 tools, no `place_order`, identity-field rejection, preview interception/invalidation), runtime status/chat/confirm against scripted model + fake MCP, step budget and loop control (last allowed step receives no tools with tool-free instructions, repeated tool calls stop at the limit, a tool call after the no-tools instruction is rejected without execution, honest fallback text when the final step returns no text), Phase 6 prompt flattening, profile/confirmation input rejection, direct model `place_order` attempt blocked before MCP, synthetic adversarial tool-data injections treated as untrusted data. |
| `tests/genieLiveMcp.test.js` | 5 | Real integration: actual backend on PGlite + compiled `mcp-server/dist/index.js` MCP server + agent runtime with a delegating scripted model. Verifies the 8 MCP tools and the 7 model tools, unauthenticated/invalid-token rejection, per-user isolation, chat → streamed tool events → `data-preview` → confirm → real order `/^TG-/` → duplicate confirm 409 `ORDER_ALREADY_PLACED` → follow-up `track_order`/`cancel_order`, redaction, multi-turn history; Phase 6 adds real-MCP allergen/uncertain-data/diet guardrails, ₹1,999/₹2,000/₹2,001 boundary, closed kitchen, forged/cross-user/reused/modified/expired confirmations, cross-user tracking/cancellation and an adversarial dataset-description chat turn rejected by the backend. |

Most tests do **not** require a running PostgreSQL server (PGlite PostgreSQL WASM exercises
the SQL, migrations, constraints and transactions in a real PostgreSQL dialect).
`tests/genieLiveMcp.test.js` and the MCP integration suite need the local PostgreSQL 17.12
server running (they use `backend/.env` and ephemeral backend ports). The automated backend
suite stays offline for LLM inference: it uses scripted/delegating models against fake or real
MCP servers and does not call a paid/remote provider. Real provider inference was verified
separately in a live manual/browser pass as described below. The `pg` driver path, migrations,
dataset import and the full API were verified against the live local PostgreSQL 17.12 server:

- **Live API + direct-PostgreSQL script (Phase 3):** 46 / 46 checks passed (health/DB, dataset,
  M1 auth/profile, M2 catalogue/cart/orders, guardrails, tracking/cancel, DB persistence).
- **Live Genie route checks (Phase 5):** against the backend on 4000 and Vite proxy on 5173 —
  `/api/health` 200 `database:"ok"`; `/api/genie/status` → 200 `{configured:true,
  provider:"google", model:"gemini-3.5-flash-lite"}`; chat/confirm without token → 401;
  authenticated chat → 200 `text/event-stream`; earlier unconfigured checks (503
  `AI_NOT_CONFIGURED`, 409 `PREVIEW_REQUIRED`, 400 `VALIDATION_ERROR`, logout → `/auth/me`
  401) remain covered by the test suite.
- **Live real-provider verification (Phase 5 final):** with a free-tier key in `backend/.env`
  and model `gemini-3.5-flash-lite`, genuine Gemini requests produced streamed SSE replies
  and real MCP tool calls across seven CLI turns and a full desktop/mobile Playwright run.
  `preview_order` created no order; explicit `/api/genie/confirm` placed `TG-MY2GBXER-0879EE`
  (₹282, later cancelled via `cancel_order`) and the desktop browser approval flow placed
  `TG-MY2GRVEG-6693D9` (₹3,003, above ₹2,000) after ticking the approval checkbox; duplicate
  confirm returned 409 `ORDER_ALREADY_PLACED`. Earlier `gemini-2.5-flash` returned an upstream
  404 surfaced as the safe fixed provider error message.
- **Real browser verification (Playwright Chromium, desktop + mobile):** Phase 3 34 / 34
  checks; Phase 5 final live run passed on desktop 1440×900 and mobile 390×844 against the
  real stack (real Gemini + MCP, signed-in disposable account, 0 console/page errors, 0 failed
  requests, no horizontal overflow); earlier pre-key runs (25 / 25 checks, unconfigured state
  + intercepted Genie UI flow, and a separate live login/logout flow) remain valid. See the
  root `README.md` verification table for details.

---

## 7. Known limitations / manual steps

- **Admin-only environment tasks remain on this machine:** PostgreSQL 17.12 runs as a
  user-mode process and `psql` is not on the persistent user PATH. Installing/registering the
  Windows service (elevated official installer/winget, or `pg_ctl register` with a suitable
  service account) and persisting PATH remain manual; see §2.1. Neither blocks running the
  stack from a normal user terminal.
- `npm run db:setup` and npm test wrappers hit a silent exit / `spawn EPERM` in this sandbox;
  invoke `node scripts/setup-db.js`, `node scripts/import-dataset.js` and
  `node node_modules/vitest/vitest.mjs run` directly if that happens.
- Live and browser verification left test data in `twiggy_genie` (observed after
  verification: 48 users, 52 sessions, 17 orders, 17 order items, 50 status-history rows, 30
  confirmations, 15 cart items); dataset rows are unchanged (120 restaurants, 3,000 dishes,
  9 closed, 0 orphans). Clear test data before a demo if a clean database is wanted.
- Auth uses bearer tokens in `localStorage` (simple for SPA + future MCP clients) rather than
  HTTP-only cookies/CSRF; tokens are hashed at rest and expire by TTL.
- Rate limiting is in-memory (single process).
- No email verification, password reset, refresh-token rotation, or account deletion.
- ETA uses straight-line Haversine at a fixed assumed speed, not road routing or live traffic.
- Order status changes happen only through the labelled simulator endpoint (no real kitchen
  or delivery integration).
- The importer imports restaurants and dishes; the 40 evaluation intents stay in
  `data/intents.json` (not required in PostgreSQL for M1/M2).
- **Live provider verified, but model lifecycle and step budget remain operational limits:**
  real Gemini (`gemini-3.5-flash-lite`) inference, streaming, MCP tools, preview, approval and
  placement were verified live with a free-tier key stored only in `backend/.env`. The older
  `gemini-2.5-flash` default is retired for new Google keys (upstream 404 → safe fixed error
  message). Provider 401/429/quota paths share the same safe error handling and unit tests but
  were not load-tested against live Google. Each turn is capped at `AI_MAX_STEPS` (default 8,
  clamped 1–12), which also stops repeated/infinite tool calls. The final allowed generation
  is reserved for a tool-free answer: the provider receives no tools and `toolChoice:
  "none"` plus final-answer instructions, so exploratory turns end with real text instead
  of stopping silently after a tool call. A tool call from a model that ignores the
  no-tools instruction is rejected without execution, and if the final step returns no text
  the runtime emits a short honest fallback notice. Automated tests still use
  scripted/delegating models rather than the live provider.
- **Phase 6 guardrail verification scope:** the new guardrail tests use the real Express
  backend, real MCP server and scripted models (plus isolated PGlite for malformed-row
  cases); no new live Gemini call was made for Phase 6. Uncertainty is handled fail-closed
  for profiles that have saved allergens (a profile with no allergens is not blocked by a
  malformed allergen row). The original 120 restaurants, 3,000 dishes and 40 intents were not
  modified.
- **Genie pending confirmations live in a single-process in-memory store** keyed by
  `(userId, conversationId)` with TTL/LRU; a backend restart drops pending previews (users
  simply preview again) and multiple replicas would not share them. Chat history itself is
  kept by the browser in `sessionStorage` per signed-in user and re-sent (sanitised/bounded)
  each turn.
- **Genie depends on the MCP server** at `MCP_URL` (default `http://127.0.0.1:5001/mcp`); if it
  is down or does not expose all eight tools, chat returns 503 `MCP_UNAVAILABLE` /
  `MCP_TOOLS_MISMATCH` and confirm cannot verify the cart. Each agent request opens its own
  MCP session and forwards the user's bearer token, so MCP auth rate-limit behaviour applies.
- The evaluation harness exists in `../evals/` (Phase 7). `scripts/` remains a placeholder
  for repository-level helper scripts. The backend is deployed on Render for the live site; see
  the root `README.md` for production URLs.
