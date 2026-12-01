# Repository Guidelines

## Project Overview

This environment operates a coordinated two-tier AI routing and telemetry ecosystem:
1. **Antigravity Proxy** (`/opt/antigravity-proxy`): A dedicated, high-fidelity reverse proxy and visual telemetry dashboard (`antigravity-proxy.service`, port `3321`, served at `https://api.aihub.ovh/dashboard`). It serves as the visual overlay and analytics layer with real-time statistics, multi-account pooling, automated 429 failover, and accurate rolling 5-hour and 7-day quota synchronization for Google Cloud Code / Antigravity accounts.
2. **OmniRoute** (`/root/OmniRoute`): The universal AI proxy gateway (`omniroute.service`, port `20128`) providing enterprise-grade multi-provider orchestration across 350+ AI providers, 19 combo routing strategies, provider circuit breakers, and streaming protocol translation (OpenAI, Anthropic, Gemini).

Antigravity Proxy functions as the specialized fleet manager and visual cockpit for Google Antigravity quotas, while OmniRoute handles broad AI model routing, cross-provider resilience, and developer tooling integrations. Both services operate independently; modifying or restarting one service must never disrupt the other.

---

## Architecture & Data Flow

```
[ Client / Cursor / IDE / SDK ]
       │  (OpenAI: /v1/chat/completions, Anthropic: /v1/messages, Bearer sk-ag-*)
       ▼
┌────────────────────────────────────────────────────────────────────────┐
│                   Antigravity Proxy (Port 3321)                        │
│                   Dashboard: https://api.aihub.ovh/dashboard           │
├────────────────────────────────────────────────────────────────────────┤
│ 1. Ingestion & Auth: Key validation (`src/keys.ts` -> api_keys.json)   │
│ 2. Telemetry Logger: Latency & token metrics (`src/stats.ts`)          │
│ 3. Protocol Transform: OpenAI/Anthropic -> Google Gateway schema       │
│    (`src/transform.ts`: injects thinking levels, formats SSE)          │
│ 4. Token & Account Router (`src/token.ts`):                            │
│    - Loads pooled accounts (`src/storage.ts` -> accounts.json)        │
│    - In-memory round-robin selection and dynamic cooldown tracking     │
│    - Seamless failover on 429/quota limits to candidate #2             │
│ 5. Generation Requests: Dispatched via `ANTIGRAVITY_ENDPOINTS`         │
│ 6. Quota Telemetry Sync:                                               │
│    - STRICT RULE: Queries `https://daily-cloudcode-pa.googleapis.com`  │
│    - Calls `retrieveUserQuotaSummary` to compute 5h and weekly quotas  │
│    - Serves live charts, fleet burn rates, and runway predictions      │
└──────────────────────────────────┬─────────────────────────────────────┘
                                   │
                                   ▼
┌────────────────────────────────────────────────────────────────────────┐
│                      OmniRoute Gateway (Port 20128)                    │
├────────────────────────────────────────────────────────────────────────┤
│ - Universal AI Router (350+ providers: Claude, OpenAI, Gemini, etc.)   │
│ - Combo Routing Engine (`open-sse/services/combo.ts`: 19 strategies)   │
│ - Resilience: Provider Circuit Breakers & Connection Cooldowns         │
│ - MITM Proxy Engine: Interception for Cursor, Cline, Windsurf          │
│ - Direct Antigravity Executor (`open-sse/executors/antigravity.ts`)    │
└────────────────────────────────────────────────────────────────────────┘
```

### Data Flow & Quota Principles
- **Inference vs. Quota Separation**:
  - Request generation routes through `ANTIGRAVITY_ENDPOINTS` (Prod, Daily, Autopush).
  - Quota telemetry queries **MUST strictly and exclusively use `ANTIGRAVITY_ENDPOINT_DAILY`** (`https://daily-cloudcode-pa.googleapis.com`). Production (`cloudcode-pa.googleapis.com`) returns inconsistent Gemini allowances for the same account.
- **Failover & Cooldown Architecture**:
  - *Antigravity Proxy*: Tracks per-account rate limits in memory. Upon HTTP 429 or quota exhaustion, marks the account with an exponential cooldown and transparently replays the request against the next available candidate in the pool without dropping SSE streams.
  - *OmniRoute*: Employs a three-level resilience hierarchy: Provider Circuit Breaker (trips on 408, 500-504; states: CLOSED, DEGRADED, OPEN, HALF_OPEN) -> Connection Cooldown (rate limits/429 with anti-thundering-herd backoff) -> Model Lockout (skips specific models per key).
- **Telemetry Sync**:
  - Antigravity Proxy records request latency, prompt tokens, completion tokens, and model identifiers in `usage.json` and syncs historical usage from `/root/.omniroute/storage.sqlite`.
  - Computes 24-hour and 7-day burn rates, calculating projected fleet runway hours.

---

## Key Directories

### Antigravity Proxy (`/opt/antigravity-proxy`)
- `src/`: Core TypeScript source code.
  - `src/server.ts`: Express application setup, route definitions, error middleware, static file serving.
  - `src/token.ts`: Google account token management, OAuth refresh, quota polling against `daily-cloudcode-pa.googleapis.com`, account health checks, and fleet capacity calculations.
  - `src/stats.ts`: Telemetry collection, token/latency tracking, runway predictions, SQLite synchronization.
  - `src/ui.ts`: Self-contained server-rendered dashboard UI with Chart.js analytics, matrix visualization, and modal account controls.
  - `src/transform.ts`: Bi-directional protocol translation between OpenAI/Anthropic and Google Antigravity Gateway payloads.
  - `src/keys.ts`: Local client API key authentication (`sk-ag-*`).
  - `src/oauth.ts`: Google OAuth 2.0 PKCE authentication flow and token exchange.
  - `src/constants.ts`: Endpoint URLs, model mappings (`MODEL_MAP`), default headers, OAuth credentials.
  - `src/storage.ts`: Persistent JSON storage abstraction for accounts and tokens.
- `tests/`: Test suites executed via Node.js native test runner and `tsx`.
- `docs/`: Operational documentation and incident post-mortems (`operations.md`).

### OmniRoute (`/root/OmniRoute`)
- `open-sse/`: High-performance streaming proxy engine.
  - `open-sse/executors/`: Provider adapters (`antigravity.ts`, `zcode.ts`, etc.).
  - `open-sse/services/`: Routing and resilience engines (`combo.ts`, `accountFallback.ts`, `fusion.ts`).
  - `open-sse/translator/`: Multi-format streaming transformers.
- `src/app/`: Next.js 16 App Router pages and administrative dashboard.
- `src/lib/`: Database layer (SQLite), configuration, authentication, and telemetry tracking.
- `tests/`: Unit (Vitest) and end-to-end (Playwright) test suites.

---

## Development Commands

### Antigravity Proxy (`/opt/antigravity-proxy`)
- **Development Server**:
  ```bash
  npm run dev
  # Executes: npx tsx src/server.ts (hot-reloading TypeScript on port 3321)
  ```
- **Type Checking**:
  ```bash
  node node_modules/typescript/bin/tsc --noEmit
  # or: npx tsc --noEmit
  ```
- **Build**:
  ```bash
  npm run build
  # Compiles TypeScript to ./dist
  ```
- **Production Server**:
  ```bash
  npm start
  # Executes: node dist/server.js
  ```
- **Interactive Google Account Login**:
  ```bash
  npm run login
  # Launches CLI OAuth PKCE flow to authenticate a new account
  ```
- **Running Tests**:
  ```bash
  node --import tsx tests/quota.test.ts
  node --import tsx tests/oauth-ui.test.ts
  node --import tsx tests/stats-prediction.test.ts
  ```

### OmniRoute (`/root/OmniRoute`)
- **Development Server**:
  ```bash
  npm run dev
  # Starts Next.js development server on port 20128
  ```
- **Type Checking**:
  ```bash
  npm run typecheck:core
  npm run typecheck:noimplicit:core
  ```
- **Build**:
  ```bash
  npm run build
  ```
- **Linting & Cycle Checks**:
  ```bash
  npm run lint
  npm run check:cycles
  ```
- **Testing**:
  ```bash
  npm run test:coverage
  ```

---

## Code Conventions & Common Patterns

### 1. Quota Retrieval Rules
- **Canonical Endpoint**: All quota fetches in `src/token.ts` (`retrieveUserQuotaSummary` and `fetchAvailableModels`) **MUST** use `ANTIGRAVITY_ENDPOINT_DAILY` (`https://daily-cloudcode-pa.googleapis.com`).
- **Never Hardcode Quotas**: Do not hardcode percentages, shift decimals, or substitute synthetic mock data in production code. Real numeric readings must pass through directly.
- **Fail-Closed Verification**: If quota data fails to fetch, mark the status explicitly rather than assuming 100% capacity.

### 2. Security & Credentials
- **Redaction**: Never log access tokens, refresh tokens, admin passwords, or full JSON responses into stdout or system logs. Summarize only non-sensitive telemetry fields.
- **MITM Proxy CA Trust**: When running behind local MITM proxies, configure Node to trust the CA bundle via `NODE_EXTRA_CA_CERTS=/root/.omniroute/mitm/ca.crt`. Do not disable TLS verification with `NODE_TLS_REJECT_UNAUTHORIZED=0`.

### 3. Async & Streaming Patterns
- Use native modern async patterns: prefer `Promise.withResolvers()` over raw constructor wrapping.
- All client responses support SSE streaming; always handle backpressure and wire disconnect handlers (`req.on("close")`) to abort upstream fetches promptly.
- Upstream retries on 429 must execute before committing headers to the client stream.

### 4. Module & TypeScript Practices
- **ESM Native**: Node.js ES Modules (`"type": "module"`). Use explicit file extensions in relative imports where necessary.
- **Strict Typing**: Avoid `any`. Define clean interfaces for payloads and quotas in `src/token.ts` and `src/transform.ts`.
- **Top-Level Imports Only**: No dynamic `await import()` in core request handling paths.

---

## Important Files

| File | Path | Role |
|---|---|---|
| Proxy Server Entry | `/opt/antigravity-proxy/src/server.ts` | Express application, route dispatch, error handling, static downloads. |
| Token & Quota Engine | `/opt/antigravity-proxy/src/token.ts` | Account candidate selector, token refresh, `daily-cloudcode-pa` quota polling. |
| Telemetry & Stats | `/opt/antigravity-proxy/src/stats.ts` | Token and latency tracking, burn rate calculation, SQLite synchronization. |
| Visual Dashboard | `/opt/antigravity-proxy/src/ui.ts` | Dashboard view engine with Chart.js graphs, gauges, and account management UI. |
| Schema Transformer | `/opt/antigravity-proxy/src/transform.ts` | OpenAI/Anthropic <-> Antigravity Unified Gateway protocol adapter. |
| API Key Manager | `/opt/antigravity-proxy/src/keys.ts` | Client API key authentication and permissions. |
| Operations Guide | `/opt/antigravity-proxy/docs/operations.md` | Deployment setup, Nginx reverse proxy configs, and quota incident history. |
| OmniRoute Agent Guide | `/root/OmniRoute/AGENTS.md` | Master specification, 23 Hard Rules, and provider routing conventions. |
| OmniRoute Combo Router | `/root/OmniRoute/open-sse/services/combo.ts` | Cross-provider fallback and multi-model routing engine. |
| OmniRoute Antigravity Adapter | `/root/OmniRoute/open-sse/executors/antigravity.ts` | OmniRoute internal executor for Google Cloud Code Antigravity. |

---

## Runtime & Tooling Preferences

- **Runtime**: Node.js `>= 20.0.0` (ESM native, `node:test` runner).
- **Execution**: `tsx` (`npx tsx`) for rapid TypeScript execution in development and testing without intermediate compile artifacts.
- **Package Manager**: `npm` (with `package-lock.json` lockfile integrity).
- **Service Management**:
  - Antigravity Proxy: `systemctl status antigravity-proxy.service` (Port 3321, forward via Nginx).
  - OmniRoute: `systemctl status omniroute.service` (Port 20128).
  - Do not cross-contaminate service controls.

---

## Testing & QA

### Running Test Suites
From `/opt/antigravity-proxy`:
1. **Quota Regression Test**:
   ```bash
   node --import tsx tests/quota.test.ts
   ```
   *Validates that quota retrieval targets `ANTIGRAVITY_ENDPOINT_DAILY` and correctly reports real allowances (e.g. 8% weekly) rather than production's inflated readings (81.1%).*
2. **OAuth & UI Tests**:
   ```bash
   node --import tsx tests/oauth-ui.test.ts
   ```
3. **Runway & Stats Prediction Tests**:
   ```bash
   node --import tsx tests/stats-prediction.test.ts
   ```
4. **Static Type Verification**:
   ```bash
   node node_modules/typescript/bin/tsc --noEmit
   ```

### Verification Before Closeout
After any change to quota handling or account routing:
1. Run both `tests/quota.test.ts` and `tsc --noEmit`. Both must pass with zero errors.
2. Trigger an authenticated quota refresh:
   ```bash
   curl -s -X POST http://127.0.0.1:3321/api/admin/accounts/refresh-quota -H "Authorization: Bearer <ADMIN_PASSWORD>"
   ```
3. Fetch telemetry data:
   ```bash
   curl -s http://127.0.0.1:3321/api/admin/data -H "Authorization: Bearer <ADMIN_PASSWORD>" | jq .
   ```
4. Confirm both 5-hour rolling windows and 7-day weekly percentages, reset timestamps, and model allowances are populated for every active account.
