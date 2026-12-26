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

## Deploy to Railway

1. Connect this GitHub repository in Railway (**New Project → Deploy from GitHub repo**).
2. Configure commands:
   - **Build Command**: `npm run build`
   - **Start Command**: `npm start`
3. Set Environment Variables in Railway:
   - `GEMINI_API_KEY` — Your Google Gemini API key
   - `GEMINI_MODEL` — `gemini-2.5-flash` (optional)
