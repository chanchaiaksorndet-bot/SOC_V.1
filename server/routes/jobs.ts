import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, requireDatabase } from '../db/client.ts';
import { backgroundJobs, socCards, systemEvents } from '../db/schema.ts';
import {
  enqueueJob,
  getQueueStats,
  processNextJob,
  type BackgroundJobType,
} from '../lib/jobs.ts';
import { computeKpiSummary } from '../lib/kpi.ts';
import { canManageSettings, canReviewCards, resolveActor } from '../middleware/actor.ts';

export const enqueueJobSchema = z.object({
  job_type: z.enum(['ocr_card', 'translate_card', 'sheets_sync', 'report_dispatch']),
  soc_id: z.string().trim().max(80).optional(),
  dedupe_key: z.string().trim().max(160).optional(),
  priority: z.number().int().min(-10).max(10).default(0),
  max_attempts: z.number().int().min(1).max(10).default(3),
  payload: z.record(z.string(), z.unknown()).default({}),
});

export function createJobsRouter(): Router {
  const router = Router();
  router.use(requireDatabase);

  // GET /api/jobs — Queue metrics & recent background jobs
  router.get('/', async (req, res) => {
    const actor = resolveActor(req);
    if (actor.role === 'crew') {
      return res.status(403).json({ error: '403 Forbidden: เฉพาะทีม SSHE ผู้บริหาร และ IT เท่านั้นที่ดูคิวงานได้' });
    }

    const db = getDb();
    const [stats, rows] = await Promise.all([
      getQueueStats(),
      db
        .select()
        .from(backgroundJobs)
        .where(actor.siteId !== 'ALL' ? eq(backgroundJobs.siteId, actor.siteId) : undefined)
        .orderBy(desc(backgroundJobs.createdAt))
        .limit(50),
    ]);

    return res.json({
      queue: stats,
      jobs: rows.map((j) => ({
        job_id: j.jobId,
        job_type: j.jobType,
        soc_id: j.socId ?? undefined,
        site_id: j.siteId,
        status: j.status,
        priority: j.priority,
        attempts: j.attempts,
        max_attempts: j.maxAttempts,
        next_run_at: j.nextRunAt.toISOString(),
        started_at: j.startedAt?.toISOString(),
        completed_at: j.completedAt?.toISOString(),
        duration_ms: j.durationMs ?? undefined,
        last_error: j.lastError ?? undefined,
        result: j.result ?? undefined,
        created_at: j.createdAt.toISOString(),
      })),
    });
  });

  // POST /api/jobs/enqueue — Manually queue an async worker job
  router.post('/enqueue', async (req, res) => {
    const actor = resolveActor(req);
    if (!canReviewCards(actor) && !canManageSettings(actor)) {
      return res.status(403).json({ error: '403 Forbidden' });
    }

    const parsed = enqueueJobSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'ข้อมูลคิวงานไม่ถูกต้อง', details: parsed.error.flatten().fieldErrors });
    }

    const siteId = actor.siteId === 'ALL' ? 'RIG-ALPHA' : actor.siteId;
    const { job, deduplicated } = await enqueueJob({
      jobType: parsed.data.job_type as BackgroundJobType,
      socId: parsed.data.soc_id,
      siteId,
      dedupeKey: parsed.data.dedupe_key,
      priority: parsed.data.priority,
      maxAttempts: parsed.data.max_attempts,
      payload: parsed.data.payload,
    });

    return res.status(deduplicated ? 200 : 202).json({
      job_id: job.jobId,
      status: job.status,
      deduplicated,
    });
  });

  // POST /api/jobs/:jobId/retry — Re-queue a failed or dead-letter job immediately
  router.post('/:jobId/retry', async (req, res) => {
    const actor = resolveActor(req);
    if (!canReviewCards(actor) && !canManageSettings(actor)) {
      return res.status(403).json({ error: '403 Forbidden' });
    }

    const db = getDb();
    const [existing] = await db
      .select()
      .from(backgroundJobs)
      .where(eq(backgroundJobs.jobId, req.params.jobId))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'ไม่พบคิวงานที่ระบุ' });

    const [updated] = await db
      .update(backgroundJobs)
      .set({
        status: 'queued',
        attempts: 0,
        nextRunAt: new Date(),
        lastError: null,
        updatedAt: new Date(),
      })
      .where(eq(backgroundJobs.jobId, existing.jobId))
      .returning();

    return res.json({ job_id: updated.jobId, status: updated.status });
  });

  // POST /api/jobs/process-now — Immediately execute one due job from the queue
  router.post('/process-now', async (req, res) => {
    const actor = resolveActor(req);
    if (!canReviewCards(actor) && !canManageSettings(actor)) {
      return res.status(403).json({ error: '403 Forbidden' });
    }

    const outcome = await processNextJob();
    return res.json(outcome);
  });

  return router;
}

export function createTelemetryRouter(): Router {
  const router = Router();
  router.use(requireDatabase);

  // GET /api/telemetry/kpi — Server-computed AI & System KPIs from PostgreSQL (Blueprint Page 7 & 8)
  router.get('/kpi', async (req, res) => {
    const actor = resolveActor(req);
    if (actor.role === 'it_settings') {
      return res.status(403).json({ error: '403 Forbidden: IT Settings แยกสิทธิ์จากข้อมูลบัตร SSHE' });
    }

    const db = getDb();
    const [cardRows, eventRows, queueStats] = await Promise.all([
      db
        .select({
          language: socCards.language,
          inputMethod: socCards.inputMethod,
          rawText: socCards.rawText,
          confirmedText: socCards.confirmedText,
          aiTranslationAccurate: socCards.aiTranslationAccurate,
          aiCategoryAccurate: socCards.aiCategoryAccurate,
          criticalErrorCaught: socCards.criticalErrorCaught,
        })
        .from(socCards)
        .where(actor.siteId !== 'ALL' ? eq(socCards.siteId, actor.siteId) : undefined),
      db
        .select({
          eventType: systemEvents.eventType,
          socId: systemEvents.socId,
          durationMs: systemEvents.durationMs,
          costThb: systemEvents.costThb,
        })
        .from(systemEvents)
        .orderBy(desc(systemEvents.eventTime))
        .limit(1000),
      getQueueStats(),
    ]);

    const summary = computeKpiSummary(
      cardRows,
      eventRows.map((e) => ({
        eventType: e.eventType,
        socId: e.socId,
        durationMs: e.durationMs,
        costThb: Number(e.costThb),
      })),
      queueStats
    );

    return res.json({
      site_scope: actor.siteId,
      kpi: summary,
      generated_at: new Date().toISOString(),
    });
  });

  return router;
}
