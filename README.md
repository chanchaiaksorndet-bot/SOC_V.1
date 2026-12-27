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
- `npm run build` — Build frontend assets into `dist/`
- `npm start` — Run Express in production mode serving `dist/` and `/api/*`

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
