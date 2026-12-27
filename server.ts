import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { checkDbHealth } from './server/db/client.ts';
import { ensureDatabaseReady } from './server/db/migrate.ts';
import { isAuthRequired, isJwtSecretConfigured } from './server/lib/auth.ts';
import { getStorageBackendName } from './server/lib/storage.ts';
import { requireAuthenticatedIfEnabled } from './server/middleware/actor.ts';
import { createAuthRouter } from './server/routes/auth.ts';
import { createActionsRouter, createCardsRouter } from './server/routes/cards.ts';
import { createFilesRouter } from './server/routes/files.ts';
import { createMetaRouter } from './server/routes/meta.ts';
import { createReportsRouter } from './server/routes/reports.ts';

dotenv.config({ path: '.env.local' });
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_NAME = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const API_ACCESS_PASSCODE = (process.env.API_ACCESS_PASSCODE || '').trim();
const AI_RATE_LIMIT_MAX = Math.max(1, Number(process.env.AI_RATE_LIMIT_MAX || 30));
const AI_RATE_LIMIT_WINDOW_MS = Math.max(1000, Number(process.env.AI_RATE_LIMIT_WINDOW_MS || 60_000));
const AI_TIMEOUT_MS = Math.max(5000, Number(process.env.AI_TIMEOUT_MS || 25_000));
const ALLOWED_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);

class AiTimeoutError extends Error {
  constructor(ms: number) {
    super(`บริการ AI ใช้เวลาตอบสนองเกินกำหนด (${Math.round(ms / 1000)} วินาที) กรุณาลองใหม่หรือส่งคิวคนช่วยอ่าน`);
    this.name = 'AiTimeoutError';
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new AiTimeoutError(ms)), ms);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function logApiEvent(event: {
  event: string;
  status: number;
  duration_ms: number;
  model?: string;
  cost_thb?: number;
  error_code?: string;
}): void {
  // Structured non-PII log (Blueprint Page 5: never log observation text, images, or secrets)
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      service: 'smart-soc-platform',
      ...event,
    })
  );
}

const ALLOWED_OCR_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
]);

// Sliding-window in-memory rate limiter per client IP for /api/ai/*
const aiRateBuckets = new Map<string, number[]>();

function isValidPasscode(provided: string): boolean {
  if (!API_ACCESS_PASSCODE) return true;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(API_ACCESS_PASSCODE, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function checkAiRateLimit(ip: string): { allowed: boolean; retryAfterSec: number; remaining: number } {
  const now = Date.now();
  const cutoff = now - AI_RATE_LIMIT_WINDOW_MS;
  const timestamps = (aiRateBuckets.get(ip) || []).filter((t) => t > cutoff);

  if (timestamps.length >= AI_RATE_LIMIT_MAX) {
    const oldest = timestamps[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + AI_RATE_LIMIT_WINDOW_MS - now) / 1000));
    aiRateBuckets.set(ip, timestamps);
    return { allowed: false, retryAfterSec, remaining: 0 };
  }

  timestamps.push(now);
  aiRateBuckets.set(ip, timestamps);

  // Prune stale IP buckets occasionally to bound memory
  if (aiRateBuckets.size > 1000) {
    for (const [k, list] of aiRateBuckets.entries()) {
      const fresh = list.filter((t) => t > cutoff);
      if (fresh.length === 0) aiRateBuckets.delete(k);
      else aiRateBuckets.set(k, fresh);
    }
  }

  return {
    allowed: true,
    retryAfterSec: 0,
    remaining: Math.max(0, AI_RATE_LIMIT_MAX - timestamps.length),
  };
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'smart-soc-platform' } },
  });
}

function estimateCostThb(inputChars: number, outputChars: number, hasImage: boolean): number {
  // Approximate Gemini Flash-tier cost in THB (~0.08–0.35 THB/call for typical SOC cards)
  const imageTokens = hasImage ? 260 : 0;
  const inTokens = Math.ceil(inputChars / 3.5) + imageTokens;
  const outTokens = Math.ceil(outputChars / 3.5);
  const usd = (inTokens * 0.15 + outTokens * 0.6) / 1_000_000;
  return Number(Math.max(0.04, usd * 35).toFixed(3));
}

async function createServer() {
  try {
    await ensureDatabaseReady();
  } catch (err) {
    console.error('Database initialization warning (continuing in degraded mode):', err);
  }

  const app = express();
  const isProd = process.env.NODE_ENV === 'production';
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '12mb' }));

  // Baseline HTTP security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    if (isProd) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // CORS support for split Vercel (Frontend) + Railway (Backend) deployments
  app.use('/api', (req, res, next) => {
    const origin = (req.headers.origin || '').replace(/\/+$/, '');
    if (origin && ALLOWED_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-API-Passcode, X-Actor-Id, X-Actor-Name, X-Actor-Role, X-Actor-Site'
      );
      res.setHeader('Access-Control-Max-Age', '600');
    }
    if (req.method === 'OPTIONS') {
      return res.sendStatus(origin && !ALLOWED_ORIGINS.has(origin) && ALLOWED_ORIGINS.size > 0 ? 403 : 204);
    }
    return next();
  });

  // Passcode Gate + Rate Limit middleware for AI endpoints (/api/ai/*)
  app.use('/api/ai', (req, res, next) => {
    if (API_ACCESS_PASSCODE) {
      const provided = String(req.headers['x-api-passcode'] || '').trim();
      if (!isValidPasscode(provided)) {
        return res.status(401).json({
          error: 'ต้องระบุรหัสผ่านสิทธิ์ใช้งาน AI (X-API-Passcode) ให้ถูกต้องก่อนเรียกใช้บริการ',
          code: 'PASSCODE_REQUIRED',
        });
      }
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const rate = checkAiRateLimit(clientIp);
    res.setHeader('X-RateLimit-Limit', String(AI_RATE_LIMIT_MAX));
    res.setHeader('X-RateLimit-Remaining', String(rate.remaining));
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      return res.status(429).json({
        error: `เรียกใช้บริการ AI เกินอัตราที่กำหนด (${AI_RATE_LIMIT_MAX} ครั้ง/${Math.round(AI_RATE_LIMIT_WINDOW_MS / 1000)} วินาที) กรุณารอ ${rate.retryAfterSec} วินาทีแล้วลองใหม่`,
        code: 'RATE_LIMITED',
      });
    }
    return next();
  });

  app.get('/api/health', async (_req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    const database = await checkDbHealth();
    res.json({
      status: 'ok',
      service: 'smart-soc-platform',
      model: MODEL_NAME,
      ai_configured: Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY'),
      passcode_required: Boolean(API_ACCESS_PASSCODE),
      auth: {
        required: isAuthRequired(),
        jwt_secret_configured: isJwtSecretConfigured(),
      },
      storage: {
        backend: getStorageBackendName(),
      },
      database,
      cors_origins_count: ALLOWED_ORIGINS.size,
      rate_limit: { max: AI_RATE_LIMIT_MAX, window_ms: AI_RATE_LIMIT_WINDOW_MS },
      timestamp: new Date().toISOString(),
    });
  });

  // Mount Backend Phase 2 Auth & Private File Storage APIs
  app.use('/api/auth', createAuthRouter());
  app.use('/api/files', createFilesRouter());

  // Mount Backend Phase 1 Core REST APIs (enforces JWT auth when AUTH_REQUIRED=true)
  app.use('/api/cards', requireAuthenticatedIfEnabled, createCardsRouter());
  app.use('/api/actions', requireAuthenticatedIfEnabled, createActionsRouter());
  app.use('/api/reports', requireAuthenticatedIfEnabled, createReportsRouter());
  app.use('/api', requireAuthenticatedIfEnabled, createMetaRouter());

  // POST /api/ai/ocr — Multimodal OCR for Photo / Scan / On-screen Handwriting
  app.post('/api/ai/ocr', async (req, res) => {
    const startedAt = Date.now();
    try {
      const { imageDataUrl, language = 'th', glossary = [] } = req.body as {
        imageDataUrl?: string;
        language?: string;
        glossary?: Array<{ term: string; th: string; en: string; ms: string }>;
      };

      if (!imageDataUrl || typeof imageDataUrl !== 'string') {
        return res.status(400).json({ error: 'กรุณาแนบไฟล์ภาพหรือลายมือบนจอก่อนสั่งอ่านข้อความ' });
      }

      const match = imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (!match) {
        return res.status(400).json({ error: 'รูปแบบข้อมูลภาพไม่ถูกต้อง (ต้องเป็น Data URL base64)' });
      }
      const mimeType = match[1].toLowerCase();
      const base64Data = match[2];
      if (!ALLOWED_OCR_MIME_TYPES.has(mimeType)) {
        return res.status(400).json({
          error: `ไม่รองรับชนิดไฟล์ ${mimeType} (รองรับเฉพาะ JPG, PNG, WebP, HEIC และ PDF)`,
        });
      }

      const ai = getAiClient();
      const safeGlossary = Array.isArray(glossary) ? glossary.slice(0, 100) : [];
      const glossaryText = safeGlossary.length > 0
        ? safeGlossary.map((g) => `- ${g.term}: TH="${g.th}", EN="${g.en}", MS="${g.ms}"`).join('\n')
        : '- sling, shackle, derrick, LOTO, PTW, BOP, H2S';

      const systemInstruction = [
        'You are an Offshore Drilling SSHE Safety Observation Card (SOC) OCR specialist.',
        'Read the handwritten or printed text in the image accurately in its original language (Thai, English, or Malay).',
        'CRITICAL SAFETY RULES:',
        '1. NEVER invent or guess missing/illegible text. NEVER interpret illegible fields as "no hazard" or "safe".',
        '2. If any word or phrase is illegible, mark it as "[อ่านไม่ออก]" (or "[illegible]") and set illegible_flag=true.',
        '3. PRESERVE ALL NEGATION WORDS EXACTLY (e.g., "ยังไม่ได้", "ไม่", "ห้าม", "not yet", "no", "belum", "tidak").',
        '4. Preserve all equipment names, numbers, tag IDs, and measurements verbatim.',
        '5. If the image is too blurry, dark, or shows multiple SOC cards in one photo, set blur_warning=true and explain in quality_note.',
        'Approved SSHE Glossary:\n' + glossaryText,
      ].join('\n');

      const prompt = `Target language hint: ${language}. Extract the safety observation text and any immediate action written on this Offshore SOC card image. Return strictly valid JSON.`;

      const mediaInput =
        mimeType === 'application/pdf'
          ? {
              type: 'document' as const,
              mime_type: 'application/pdf' as const,
              data: base64Data,
            }
          : {
              type: 'image' as const,
              mime_type: mimeType,
              data: base64Data,
            };

      const interaction = await withTimeout(
        ai.interactions.create({
        model: MODEL_NAME,
        system_instruction: systemInstruction,
        input: [
          mediaInput,
          {
            type: 'text',
            text: prompt,
          },
        ],
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              raw_text: {
                type: 'string',
                description: 'Exact transcribed safety observation text in the source language.',
              },
              immediate_action_detected: {
                type: 'string',
                description: 'Immediate action written on the card, or empty string if none.',
              },
              detected_language: {
                type: 'string',
                description: 'Detected language code: th, en, or ms.',
              },
              illegible_flag: {
                type: 'boolean',
                description: 'True if any important part cannot be read reliably.',
              },
              blur_warning: {
                type: 'boolean',
                description: 'True if image is blurry, low contrast, or contains multiple cards.',
              },
              quality_note: {
                type: 'string',
                description: 'Brief note in Thai about readability or image quality.',
              },
            },
            required: [
              'raw_text',
              'immediate_action_detected',
              'detected_language',
              'illegible_flag',
              'blur_warning',
              'quality_note',
            ],
          },
        },
        store: false,
      }),
        AI_TIMEOUT_MS
      );

      const rawOutput = interaction.output_text?.trim();
      if (!rawOutput) {
        logApiEvent({ event: 'ocr_run', status: 502, duration_ms: Date.now() - startedAt, model: MODEL_NAME, error_code: 'EMPTY_OUTPUT' });
        return res.status(502).json({ error: 'AI ไม่ส่งผลลัพธ์กลับ กรุณาแก้ไขด้วยตนเองหรือส่งคิวคนช่วยอ่าน' });
      }

      const parsed = JSON.parse(rawOutput);
      const durationMs = Date.now() - startedAt;
      const costThb = estimateCostThb(prompt.length + glossaryText.length, rawOutput.length, true);
      logApiEvent({ event: 'ocr_run', status: 200, duration_ms: durationMs, model: MODEL_NAME, cost_thb: costThb });

      return res.json({
        ...parsed,
        model_version: MODEL_NAME,
        duration_ms: durationMs,
        cost_thb: costThb,
      });
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      const isTimeout = err instanceof AiTimeoutError;
      const status = isTimeout ? 504 : 500;
      const message = err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการเรียก AI OCR';
      logApiEvent({
        event: 'ocr_run',
        status,
        duration_ms: durationMs,
        model: MODEL_NAME,
        error_code: isTimeout ? 'AI_TIMEOUT' : 'AI_OCR_ERROR',
      });
      return res.status(status).json({
        error: message,
        duration_ms: durationMs,
        fallback_hint: 'คงต้นฉบับไว้ให้ผู้เขียนแก้หรือส่งคิวคนช่วยอ่าน (ห้ามเดาคำที่หาย)',
      });
    }
  });

  // POST /api/ai/translate — SSHE English Translation + Category/Severity Advisory
  app.post('/api/ai/translate', async (req, res) => {
    const startedAt = Date.now();
    try {
      const {
        confirmed_text,
        immediate_action = '',
        language = 'th',
        glossary = [],
      } = req.body as {
        confirmed_text?: string;
        immediate_action?: string;
        language?: string;
        glossary?: Array<{ term: string; th: string; en: string; ms: string; context?: string }>;
      };

      if (!confirmed_text || !confirmed_text.trim()) {
        return res.status(400).json({ error: 'ไม่มีข้อความที่ยืนยันแล้วสำหรับแปลภาษา' });
      }
      if (confirmed_text.length > 5000 || immediate_action.length > 1000) {
        return res.status(400).json({ error: 'ข้อความยาวเกินกำหนด (ข้อสังเกตสูงสุด 5,000 อักษร)' });
      }

      const ai = getAiClient();
      const safeGlossary = Array.isArray(glossary) ? glossary.slice(0, 100) : [];
      const glossaryText = safeGlossary.length > 0
        ? safeGlossary
            .map((g) => `- ${g.term}: TH="${g.th}" -> EN="${g.en}" (MS="${g.ms}")${g.context ? ` [${g.context}]` : ''}`)
            .join('\n')
        : '- sling -> sling, shackle -> shackle, derrick -> derrick';

      const systemInstruction = [
        'You are an Offshore Drilling SSHE bilingual technical translator (Thai, Malay, English -> clear formal SSHE English).',
        'MANDATORY SAFETY TRANSLATION RULES:',
        '1. NEGATION PRESERVATION IS LIFE-CRITICAL. Never omit or invert negation words ("ยังไม่ได้" -> "has not yet been", "ไม่มี" -> "no / missing", "belum" -> "not yet", "tidak" -> "not").',
        '2. Keep exact equipment IDs, pressures, temperatures, heights, and locations unchanged.',
        '3. Use approved SSHE glossary terms consistently:',
        glossaryText,
        '4. Recommend one SSHE category from: ["Lifting & Rigging", "Working at Height", "Housekeeping & Slips", "Dropped Objects", "PPE & Behavior", "Equipment Integrity", "Permit & LOTO", "Positive Observation"].',
        '5. Recommend an ADVISORY severity from: ["Low", "Medium", "High", "Critical"] — note that SSHE human reviewer makes the final severity decision.',
      ].join('\n');

      const inputText = [
        `Source Language: ${language}`,
        `Confirmed Observation: ${confirmed_text}`,
        `Immediate Action: ${immediate_action || '(None provided)'}`,
      ].join('\n');

      const interaction = await withTimeout(
        ai.interactions.create({
        model: MODEL_NAME,
        system_instruction: systemInstruction,
        input: inputText,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              translation_draft: {
                type: 'string',
                description: 'Accurate SSHE English translation preserving every negation and technical number.',
              },
              immediate_action_en: {
                type: 'string',
                description: 'English translation of the immediate action, or "Pending clarification" if empty.',
              },
              suggested_category: {
                type: 'string',
                description: 'Recommended SSHE category from the allowed list.',
              },
              suggested_severity: {
                type: 'string',
                description: 'Advisory risk severity: Low, Medium, High, or Critical.',
              },
              negation_terms_found: {
                type: 'array',
                items: { type: 'string' },
                description: 'List of negation phrases detected in source/target to highlight for human reviewer.',
              },
              glossary_terms_applied: {
                type: 'array',
                items: { type: 'string' },
                description: 'Approved SSHE glossary terms applied in the translation.',
              },
              reviewer_note: {
                type: 'string',
                description: 'Short Thai advisory note for the SSHE reviewer on what to double-check.',
              },
            },
            required: [
              'translation_draft',
              'immediate_action_en',
              'suggested_category',
              'suggested_severity',
              'negation_terms_found',
              'glossary_terms_applied',
              'reviewer_note',
            ],
          },
        },
        store: false,
      }),
        AI_TIMEOUT_MS
      );

      const rawOutput = interaction.output_text?.trim();
      if (!rawOutput) {
        logApiEvent({ event: 'translate_run', status: 502, duration_ms: Date.now() - startedAt, model: MODEL_NAME, error_code: 'EMPTY_OUTPUT' });
        return res.status(502).json({ error: 'AI ไม่สามารถสร้างฉบับแปลได้ กรุณาแปลและตรวจทานด้วยตนเอง' });
      }

      const parsed = JSON.parse(rawOutput);
      const durationMs = Date.now() - startedAt;
      const costThb = estimateCostThb(inputText.length + glossaryText.length, rawOutput.length, false);
      logApiEvent({ event: 'translate_run', status: 200, duration_ms: durationMs, model: MODEL_NAME, cost_thb: costThb });

      return res.json({
        ...parsed,
        model_version: MODEL_NAME,
        duration_ms: durationMs,
        cost_thb: costThb,
      });
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      const isTimeout = err instanceof AiTimeoutError;
      const status = isTimeout ? 504 : 500;
      const message = err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการแปลภาษาด้วย AI';
      logApiEvent({
        event: 'translate_run',
        status,
        duration_ms: durationMs,
        model: MODEL_NAME,
        error_code: isTimeout ? 'AI_TIMEOUT' : 'AI_TRANSLATE_ERROR',
      });
      return res.status(status).json({
        error: message,
        duration_ms: durationMs,
      });
    }
  });

  // Mount Vite middleware in development, or serve dist/ in production
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SMART SOC Card platform running on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start SMART SOC server:', err);
  process.exit(1);
});
