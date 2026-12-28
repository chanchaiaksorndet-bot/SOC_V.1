import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { Request, Response } from 'express';
import { assertProductionAuthConfig } from './lib/auth.ts';
import { isDemoSeedingAllowed } from './db/migrate.ts';
import {
  checkRedisHealth,
  encodeRespCommand,
  isRedisConfigured,
  parseRedisUrl,
  parseRespFrame,
} from './lib/redis.ts';
import {
  DistributedRateLimiter,
  maskActorForAudit,
  sanitizeSheetCell,
} from './lib/security.ts';
import {
  asyncHandler,
  mapErrorToHttpResponse,
  wrapRouterAsync,
} from './middleware/errorHandler.ts';
import { isValidWebhookSecret } from './routes/webhooks.ts';
import { formatActionRow, formatSocApprovedRow } from './integrations/sheets.ts';
import type { DbActionItem, DbSocCard } from './db/schema.ts';

test('Security: sanitizeSheetCell neutralizes spreadsheet formula injection payloads', () => {
  assert.equal(sanitizeSheetCell('=HYPERLINK("http://evil.test","click")'), '\'=HYPERLINK("http://evil.test","click")');
  assert.equal(sanitizeSheetCell('+1+1'), "'+1+1");
  assert.equal(sanitizeSheetCell('-2+3'), "'-2+3");
  assert.equal(sanitizeSheetCell('@SUM(A1:A10)'), "'@SUM(A1:A10)");
  assert.equal(sanitizeSheetCell('Damaged sling at Pipe Deck'), 'Damaged sling at Pipe Deck');
  assert.equal(sanitizeSheetCell(42), 42);
});

test('Security: formatSocApprovedRow & formatActionRow sanitize formula-prefixed cells', () => {
  const now = new Date('2026-12-28T05:00:00.000Z');
  const injectedCard: DbSocCard = {
    socId: 'SOC-2612-INJ1',
    clientId: 'cli-inj-1',
    siteId: 'MM-434',
    locationId: 'LOC-A-PD01',
    shift: 'Day',
    reportDate: '2026-12-28',
    observedAt: now,
    submittedAt: now,
    authorId: 'usr-crew-01',
    authorName: 'Crew',
    language: 'en',
    inputMethod: 'smart_form',
    status: '06_approved',
    fileId: null,
    fileCount: 0,
    rawText: '=IMPORTXML("http://evil","/")',
    confirmedText: '=IMPORTXML("http://evil","/")',
    immediateAction: '+cmd|" /C calc"!A0',
    modelVersion: null,
    illegibleFlag: false,
    needsHumanTranscribe: false,
    blurWarning: false,
    translationDraft: '=IMPORTXML("http://evil","/")',
    immediateActionEn: '+cmd|" /C calc"!A0',
    approvedEn: '=IMPORTXML("http://evil","/")',
    suggestedCategory: 'Equipment Integrity',
    category: 'Equipment Integrity',
    suggestedSeverity: 'High',
    severity: 'High',
    revision: 1,
    reviewerId: 'usr-sshe-01',
    reviewerName: 'Reviewer',
    reviewedAt: now,
    returnReason: null,
    returnField: null,
    negationAlert: [],
    aiTranslationAccurate: true,
    aiCategoryAccurate: true,
    criticalErrorCaught: false,
    syncStatus: 'queued',
    syncedAt: null,
    syncAttempts: 0,
    syncError: null,
    createdAt: now,
    updatedAt: now,
  };

  const row = formatSocApprovedRow(injectedCard, now.toISOString());
  assert.equal(row[6], '\'=IMPORTXML("http://evil","/")');
  assert.equal(row[9], '\'+cmd|" /C calc"!A0');

  const act: DbActionItem = {
    actionId: 'ACT-2612-INJ1',
    socId: 'SOC-2612-INJ1',
    description: '@SUM(A1:A9)',
    owner: 'Foreman',
    dueDate: '2026-12-30',
    status: 'Open',
    evidence: '=1+1',
    verifiedBy: null,
    verifiedAt: null,
    createdAt: now,
  };
  const actRow = formatActionRow(act);
  assert.equal(actRow[2], "'@SUM(A1:A9)");
  assert.equal(actRow[6], "'=1+1");
});

test('Security: maskActorForAudit redacts email PII while keeping non-email actor IDs intact', () => {
  assert.equal(maskActorForAudit('somchai@rig-alpha.offshore.local'), 'so***@rig-alpha.offshore.local');
  assert.equal(maskActorForAudit('a@x.io'), 'a***@x.io');
  assert.equal(maskActorForAudit('usr-crew-01'), 'usr-crew-01');
  assert.equal(maskActorForAudit('system/worker'), 'system/worker');
});

test('Security: Email webhook validation fails closed in production when EMAIL_WEBHOOK_SECRET is unset', () => {
  const prevEnv = process.env.NODE_ENV;
  const prevSecret = process.env.EMAIL_WEBHOOK_SECRET;
  try {
    delete process.env.EMAIL_WEBHOOK_SECRET;
    process.env.NODE_ENV = 'production';
    assert.equal(isValidWebhookSecret(''), false);
    assert.equal(isValidWebhookSecret('anything'), false);

    process.env.EMAIL_WEBHOOK_SECRET = 'super-secret-webhook-key';
    assert.equal(isValidWebhookSecret('super-secret-webhook-key'), true);
    assert.equal(isValidWebhookSecret('wrong-secret'), false);

    delete process.env.EMAIL_WEBHOOK_SECRET;
    process.env.NODE_ENV = 'development';
    assert.equal(isValidWebhookSecret(''), true);
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
    if (prevSecret === undefined) delete process.env.EMAIL_WEBHOOK_SECRET;
    else process.env.EMAIL_WEBHOOK_SECRET = prevSecret;
  }
});

test('Security: assertProductionAuthConfig fails fast when AUTH_REQUIRED=true without AUTH_JWT_SECRET in production', () => {
  const prevEnv = process.env.NODE_ENV;
  const prevReq = process.env.AUTH_REQUIRED;
  const prevSec = process.env.AUTH_JWT_SECRET;
  try {
    process.env.NODE_ENV = 'production';
    process.env.AUTH_REQUIRED = 'true';
    delete process.env.AUTH_JWT_SECRET;
    assert.throws(() => assertProductionAuthConfig(), /SECURITY_CONFIG_ERROR/);

    process.env.AUTH_JWT_SECRET = '0123456789abcdef0123456789abcdef';
    assert.doesNotThrow(() => assertProductionAuthConfig());
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
    if (prevReq === undefined) delete process.env.AUTH_REQUIRED;
    else process.env.AUTH_REQUIRED = prevReq;
    if (prevSec === undefined) delete process.env.AUTH_JWT_SECRET;
    else process.env.AUTH_JWT_SECRET = prevSec;
  }
});

test('DB Safety: isDemoSeedingAllowed blocks automatic demo seeding in production unless ALLOW_DEMO_SEED=true', () => {
  const prevEnv = process.env.NODE_ENV;
  const prevAllow = process.env.ALLOW_DEMO_SEED;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.ALLOW_DEMO_SEED;
    assert.equal(isDemoSeedingAllowed(), false);

    process.env.ALLOW_DEMO_SEED = 'true';
    assert.equal(isDemoSeedingAllowed(), true);

    process.env.NODE_ENV = 'development';
    delete process.env.ALLOW_DEMO_SEED;
    assert.equal(isDemoSeedingAllowed(), true);
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
    if (prevAllow === undefined) delete process.env.ALLOW_DEMO_SEED;
    else process.env.ALLOW_DEMO_SEED = prevAllow;
  }
});

test('Redis RESP2 encoder, parser, URL parser, and graceful fallback work accurately', async () => {
  assert.equal(encodeRespCommand(['SET', 'k', 'v', 'EX', 5]), '*5\r\n$3\r\nSET\r\n$1\r\nk\r\n$1\r\nv\r\n$2\r\nEX\r\n$1\r\n5\r\n');

  assert.deepEqual(parseRespFrame(Buffer.from('+PONG\r\n')), { value: 'PONG', bytesConsumed: 7 });
  assert.deepEqual(parseRespFrame(Buffer.from(':42\r\n')), { value: 42, bytesConsumed: 5 });
  assert.deepEqual(parseRespFrame(Buffer.from('$5\r\nhello\r\n')), { value: 'hello', bytesConsumed: 11 });
  assert.deepEqual(parseRespFrame(Buffer.from('$-1\r\n')), { value: null, bytesConsumed: 5 });
  assert.deepEqual(parseRespFrame(Buffer.from('*2\r\n$2\r\nok\r\n:1\r\n')), {
    value: ['ok', 1],
    bytesConsumed: 16,
  });
  assert.equal(parseRespFrame(Buffer.from('$10\r\nshort')), null);

  const parsed = parseRedisUrl('rediss://default:secret%23pass@redis.railway.internal:6380/2');
  assert.equal(parsed.host, 'redis.railway.internal');
  assert.equal(parsed.port, 6380);
  assert.equal(parsed.username, 'default');
  assert.equal(parsed.password, 'secret#pass');
  assert.equal(parsed.db, 2);
  assert.equal(parsed.useTls, true);

  const prevUrl = process.env.REDIS_URL;
  try {
    delete process.env.REDIS_URL;
    assert.equal(isRedisConfigured(), false);
    const health = await checkRedisHealth();
    assert.deepEqual(health, { configured: false, connected: false });
  } finally {
    if (prevUrl === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = prevUrl;
  }
});

test('DistributedRateLimiter enforces limits, bounds memory, and falls back smoothly without Redis', async () => {
  const prevUrl = process.env.REDIS_URL;
  delete process.env.REDIS_URL;
  try {
    const limiter = new DistributedRateLimiter({
      namespace: 'test',
      maxRequests: 3,
      windowMs: 60_000,
      maxBuckets: 100,
    });
    const r1 = await limiter.check('10.0.0.1');
    const r2 = await limiter.check('10.0.0.1');
    const r3 = await limiter.check('10.0.0.1');
    const r4 = await limiter.check('10.0.0.1');

    assert.equal(r1.allowed, true);
    assert.equal(r2.allowed, true);
    assert.equal(r3.allowed, true);
    assert.equal(r3.remaining, 0);
    assert.equal(r4.allowed, false);
    assert.ok(r4.retryAfterSec >= 1);
    assert.equal(r4.backend, 'memory');

    // Verify bounded bucket pruning under many unique IPs
    for (let i = 0; i < 160; i++) {
      limiter.checkSync(`192.168.1.${i}`);
    }
    assert.ok(limiter.size() <= 100);
  } finally {
    if (prevUrl !== undefined) process.env.REDIS_URL = prevUrl;
  }
});

test('Express 4 asyncHandler, wrapRouterAsync, and mapErrorToHttpResponse handle DB & async errors cleanly', async () => {
  assert.equal(mapErrorToHttpResponse({ code: '23503' }).status, 400);
  assert.equal(mapErrorToHttpResponse({ code: '23505' }).status, 409);
  assert.equal(mapErrorToHttpResponse({ type: 'entity.too.large' }).status, 413);
  assert.equal(mapErrorToHttpResponse(new Error('boom')).status, 500);

  let caughtErr: unknown = null;
  const wrapped = asyncHandler(async () => {
    throw new Error('async failure');
  });
  wrapped({} as Request, {} as Response, (err) => {
    caughtErr = err;
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(caughtErr instanceof Error);
  assert.equal((caughtErr as Error).message, 'async failure');

  // Verify wrapRouterAsync wraps registered Express router handlers
  const router = express.Router();
  router.get('/fail', async () => {
    throw new Error('router async error');
  });
  wrapRouterAsync(router);
  const layer = (router as unknown as { stack: Array<{ route?: { stack: Array<{ handle: (req: Request, res: Response, next: (e?: unknown) => void) => void }> } }> }).stack[0];
  let routerErr: unknown = null;
  layer.route!.stack[0].handle({} as Request, {} as Response, (e) => {
    routerErr = e;
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(routerErr instanceof Error);
  assert.equal((routerErr as Error).message, 'router async error');
});
