import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { checkDbHealth, closeDbPool } from './server/db/client.ts';
import { ensureDatabaseReady } from './server/db/migrate.ts';
import {
  ALLOWED_OCR_MIME_TYPES,
  AiTimeoutError,
  MODEL_NAME,
  isAiConfigured,
  runGeminiOcr,
  runGeminiTranslate,
} from './server/lib/ai.ts';
import { isEmailProviderConfigured, isEmailSendingEnabled } from './server/integrations/email.ts';
import { isGoogleSheetsConfigured } from './server/integrations/sheets.ts';
import { assertProductionAuthConfig, isAuthRequired, isJwtSecretConfigured } from './server/lib/auth.ts';
import {
  getQueueStats,
  isEmbeddedWorkerEnabled,
  isWorkerRunning,
  startWorkerLoop,
  stopWorkerLoop,
} from './server/lib/jobs.ts';
import { checkRedisHealth } from './server/lib/redis.ts';
import { DistributedRateLimiter } from './server/lib/security.ts';
import { getStorageBackendName } from './server/lib/storage.ts';
import { requireAuthenticatedIfEnabled } from './server/middleware/actor.ts';
import { gzipCompressionMiddleware } from './server/middleware/compress.ts';
import { asyncHandler, globalErrorMiddleware } from './server/middleware/errorHandler.ts';
import { createAuthRouter } from './server/routes/auth.ts';
import { createActionsRouter, createCardsRouter } from './server/routes/cards.ts';
import { createFilesRouter } from './server/routes/files.ts';
import { createJobsRouter, createTelemetryRouter } from './server/routes/jobs.ts';
import { createMetaRouter } from './server/routes/meta.ts';
import { createOperationsRouter } from './server/routes/operations.ts';
import { createReportsRouter } from './server/routes/reports.ts';
import { createWebhooksRouter } from './server/routes/webhooks.ts';

dotenv.config({ path: '.env.local' });
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const API_ACCESS_PASSCODE = (process.env.API_ACCESS_PASSCODE || '').trim();
const AI_RATE_LIMIT_MAX = Math.max(1, Number(process.env.AI_RATE_LIMIT_MAX || 30));
const AI_RATE_LIMIT_WINDOW_MS = Math.max(1000, Number(process.env.AI_RATE_LIMIT_WINDOW_MS || 60_000));
const API_RATE_LIMIT_MAX = Math.max(20, Number(process.env.API_RATE_LIMIT_MAX || 300));
const API_RATE_LIMIT_WINDOW_MS = Math.max(1000, Number(process.env.API_RATE_LIMIT_WINDOW_MS || 60_000));
const ALLOWED_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);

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

// Distributed Redis-backed rate limiters with bounded in-memory fallback
const aiRateLimiter = new DistributedRateLimiter({
  namespace: 'ai',
  maxRequests: AI_RATE_LIMIT_MAX,
  windowMs: AI_RATE_LIMIT_WINDOW_MS,
  maxBuckets: 2000,
});

const apiRateLimiter = new DistributedRateLimiter({
  namespace: 'api',
  maxRequests: API_RATE_LIMIT_MAX,
  windowMs: API_RATE_LIMIT_WINDOW_MS,
  maxBuckets: 4000,
});

function isValidPasscode(provided: string): boolean {
  if (!API_ACCESS_PASSCODE) return true;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(API_ACCESS_PASSCODE, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function createServer() {
  assertProductionAuthConfig();
  try {
    await ensureDatabaseReady();
    if (isEmbeddedWorkerEnabled()) {
      startWorkerLoop();
    }
  } catch (err) {
    console.error('Database initialization warning (continuing in degraded mode):', err);
  }

  const app = express();
  const isProd = process.env.NODE_ENV === 'production';
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(gzipCompressionMiddleware(1024));
  app.use(express.json({ limit: '12mb' }));

  // Baseline HTTP security headers (including CSP)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob: https:; connect-src 'self' https:; font-src 'self' data: https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    );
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

  // Global API rate limiter (skips /api/health and SSE stream)
  app.use(
    '/api',
    asyncHandler(async (req, res, next) => {
      if (req.method === 'OPTIONS' || req.path === '/health' || req.path === '/telemetry/stream') {
        return next();
      }
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      const rate = await apiRateLimiter.check(clientIp);
      res.setHeader('X-RateLimit-Limit', String(rate.limit));
      res.setHeader('X-RateLimit-Remaining', String(rate.remaining));
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSec));
        return res.status(429).json({
          error: `เรียกใช้ API เกินอัตราที่กำหนด กรุณารอ ${rate.retryAfterSec} วินาทีแล้วลองใหม่`,
          code: 'API_RATE_LIMITED',
        });
      }
      return next();
    })
  );

  // Auth Gate + Passcode Gate + Redis-backed Rate Limit middleware for AI endpoints (/api/ai/*)
  app.use(
    '/api/ai',
    requireAuthenticatedIfEnabled,
    asyncHandler(async (req, res, next) => {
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
      const rate = await aiRateLimiter.check(clientIp);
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
    })
  );

  app.get(
    '/api/health',
    asyncHandler(async (_req, res) => {
      const [database, redis, queue] = await Promise.all([
        checkDbHealth(),
        checkRedisHealth(),
        getQueueStats(),
      ]);
      res.json({
        status: 'ok',
        service: 'smart-soc-platform',
        model: MODEL_NAME,
        ai_configured: isAiConfigured(),
        passcode_required: Boolean(API_ACCESS_PASSCODE),
        auth: {
          required: isAuthRequired(),
          jwt_secret_configured: isJwtSecretConfigured(),
        },
        storage: {
          backend: getStorageBackendName(),
        },
        worker: {
          embedded: isEmbeddedWorkerEnabled(),
          running: isWorkerRunning(),
          queue,
        },
        integrations: {
          sheets_configured: isGoogleSheetsConfigured(),
          email_configured: isEmailProviderConfigured(),
          email_sending_enabled: isEmailSendingEnabled(),
        },
        database,
        redis,
        cors_origins_count: ALLOWED_ORIGINS.size,
        rate_limit: {
          ai_max: AI_RATE_LIMIT_MAX,
          api_max: API_RATE_LIMIT_MAX,
          window_ms: AI_RATE_LIMIT_WINDOW_MS,
        },
        timestamp: new Date().toISOString(),
      });
    })
  );

  // Mount Backend Phase 2 Auth & Private File Storage APIs
  app.use('/api/auth', createAuthRouter());
  app.use('/api/files', createFilesRouter());
  app.use('/api/webhooks', createWebhooksRouter());

  // Mount Backend Phase 3 Job Queue, Live Telemetry KPI & P2 PTW/Audit CRUD APIs
  app.use('/api/jobs', requireAuthenticatedIfEnabled, createJobsRouter());
  app.use('/api/telemetry', requireAuthenticatedIfEnabled, createTelemetryRouter());
  app.use('/api/ops', requireAuthenticatedIfEnabled, createOperationsRouter());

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

      const result = await runGeminiOcr({ mimeType, base64Data, language, glossary });
      logApiEvent({
        event: 'ocr_run',
        status: 200,
        duration_ms: result.duration_ms,
        model: result.model_version,
        cost_thb: result.cost_thb,
      });
      return res.json(result);
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      const isTimeout = err instanceof AiTimeoutError;
      const isEmpty = err instanceof Error && err.message === 'EMPTY_OUTPUT';
      const status = isTimeout ? 504 : isEmpty ? 502 : 500;
      const message = isEmpty
        ? 'AI ไม่ส่งผลลัพธ์กลับ กรุณาแก้ไขด้วยตนเองหรือส่งคิวคนช่วยอ่าน'
        : err instanceof Error
        ? err.message
        : 'เกิดข้อผิดพลาดในการเรียก AI OCR';
      logApiEvent({
        event: 'ocr_run',
        status,
        duration_ms: durationMs,
        model: MODEL_NAME,
        error_code: isTimeout ? 'AI_TIMEOUT' : isEmpty ? 'EMPTY_OUTPUT' : 'AI_OCR_ERROR',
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

      const result = await runGeminiTranslate({
        confirmedText: confirmed_text,
        immediateAction: immediate_action,
        language,
        glossary,
      });
      logApiEvent({
        event: 'translate_run',
        status: 200,
        duration_ms: result.duration_ms,
        model: result.model_version,
        cost_thb: result.cost_thb,
      });
      return res.json(result);
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      const isTimeout = err instanceof AiTimeoutError;
      const isEmpty = err instanceof Error && err.message === 'EMPTY_OUTPUT';
      const status = isTimeout ? 504 : isEmpty ? 502 : 500;
      const message = isEmpty
        ? 'AI ไม่สามารถสร้างฉบับแปลได้ กรุณาแปลและตรวจทานด้วยตนเอง'
        : err instanceof Error
        ? err.message
        : 'เกิดข้อผิดพลาดในการแปลภาษาด้วย AI';
      logApiEvent({
        event: 'translate_run',
        status,
        duration_ms: durationMs,
        model: MODEL_NAME,
        error_code: isTimeout ? 'AI_TIMEOUT' : isEmpty ? 'EMPTY_OUTPUT' : 'AI_TRANSLATE_ERROR',
      });
      return res.status(status).json({
        error: message,
        duration_ms: durationMs,
      });
    }
  });

  // Global Express 4 error middleware for all /api/* routes (never leaks stack traces)
  app.use('/api', globalErrorMiddleware);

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
    app.use(
      express.static(distPath, {
        maxAge: '1y',
        immutable: true,
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('index.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('manifest.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`SMART SOC Card platform running on http://0.0.0.0:${PORT}`);
  });

  const shutdown = async () => {
    stopWorkerLoop();
    server.close();
    await closeDbPool();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
}

createServer().catch((err) => {
  console.error('Failed to start SMART SOC server:', err);
  process.exit(1);
});
