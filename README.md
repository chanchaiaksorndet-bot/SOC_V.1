# SMART SOC Card — Offshore SSHE Platform

Offshore Drilling SSHE Safety Observation Card (SOC) platform featuring multilingual AI OCR & translation (Thai, English, Malay), offline draft persistence, human-in-the-loop review with negation safety guards, report approval gating, and dual SSHE & AI KPI dashboards.

## Prerequisites

- **Node.js** 20 LTS or newer
- **Gemini API Key** (required only for live AI OCR and AI Translation endpoints)

## Run Locally

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables:
   ```bash
   cp .env.example .env
   ```
   Edit `.env` and set your `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`, default `gemini-2.5-flash`).
3. Start the development server:
   ```bash
   npm run dev
   ```
4. Open `http://localhost:3000` in your browser and verify health at `GET /api/health`.

## Scripts

- `npm run dev` — Run Express + Vite middleware in development mode
- `npm run lint` — Run TypeScript type checking (`tsc --noEmit`)
- `npm test` — Run unit tests (`cer.test.ts` & `backend.test.ts`)
- `npm run build` — Build frontend assets into `dist/`
- `npm start` — Run Express in production mode serving `dist/` and `/api/*`
- `npm run db:generate` — Generate Drizzle SQL migrations from `server/db/schema.ts`
- `npm run db:push` — Push schema directly to PostgreSQL (`DATABASE_URL`)
- `npm run db:seed` — Seed initial 32-card pilot dataset idempotently into PostgreSQL

## Backend Phase 1 (PostgreSQL + Drizzle ORM + Core REST API)

Set `DATABASE_URL` (e.g., via Railway PostgreSQL plugin) and run:
```bash
npm run db:push
npm run db:seed
```

Core REST endpoints (all enforce RBAC + site isolation):
- `GET /api/health` — Service, AI, Passcode, and live PostgreSQL health
- `GET /api/cards`, `GET /api/cards/:socId` — Scoped card listing & detail (`403` + `rbac_403` audit on scope violation)
- `POST /api/cards` — Idempotent card creation by `client_id` (T03)
- `POST /api/cards/:socId/confirm` — Author confirmation into `04_pending_review`
- `POST /api/cards/:socId/review` — Optimistic locking (`409 Conflict`) + Server-side T02 Negation Guard (`422`)
- `POST /api/cards/:socId/reopen` — Open new revision for approved cards
- `GET/POST /api/cards/:socId/actions`, `PATCH /api/actions/:actionId` — Corrective actions lifecycle
- `GET/POST /api/reports`, `PATCH /api/reports/:id`, `POST /api/reports/:id/{approve,send,cancel}` — SHA-256 Approval Hash Gate (T04)
- `GET/POST/DELETE /api/{glossary,locations,recipients}`, `GET /api/events` — Master data & non-PII KPI telemetry

## Security Controls (Cloud Ready)

- **Passcode Gate (`API_ACCESS_PASSCODE`)**: When set on the server, `/api/ai/ocr` and `/api/ai/translate` require header `X-API-Passcode` (verified with `crypto.timingSafeEqual`). The UI automatically detects `passcode_required: true` from `/api/health` and shows a session-only passcode field in the sidebar.
- **Rate Limiting**: Built-in sliding-window rate limiter on `/api/ai/*` (default `30` requests / `60s` per IP via `AI_RATE_LIMIT_MAX` & `AI_RATE_LIMIT_WINDOW_MS`).
- **CORS (`ALLOWED_ORIGIN`)**: Comma-separated allowlist for split frontend/backend deployments.

## Deployment

### Option A: Single-Service on Railway (Recommended)
`railway.json` is pre-configured with `npm run build`, `npm start`, and `/api/health` healthcheck.
1. Connect this GitHub repository in Railway (**New Project → Deploy from GitHub repo**).
2. Add Environment Variables:
   - `GEMINI_API_KEY` — Your Google Gemini API key
   - `GEMINI_MODEL` — `gemini-2.5-flash` (optional)
   - `API_ACCESS_PASSCODE` — Team passcode to protect AI endpoints (recommended)
3. Generate a public domain in **Settings → Networking**.

### Option B: Split Deployment — Vercel (Frontend) + Railway (Backend)
`vercel.json` is pre-configured for the Vite SPA frontend.
1. Deploy the repository to **Railway** first and copy its public URL (e.g. `https://soc-api.up.railway.app`).
2. Deploy the same repository to **Vercel** and set Environment Variable:
   - `VITE_API_BASE_URL` = `https://soc-api.up.railway.app`
3. Copy the Vercel production URL (e.g. `https://soc-card.vercel.app`) and set on **Railway**:
   - `ALLOWED_ORIGIN` = `https://soc-card.vercel.app`
   - `API_ACCESS_PASSCODE` = *(your team passcode)*
