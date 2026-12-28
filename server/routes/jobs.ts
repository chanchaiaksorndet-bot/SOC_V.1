import crypto from 'crypto';
import { Router } from 'express';
import { desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, requireDatabase } from '../db/client.ts';
import {
  actionItems,
  auditFindings,
  backgroundJobs,
  ptwPermits,
  reportPackages,
  socCards,
  socFiles,
  socRevisions,
  systemEvents,
} from '../db/schema.ts';
import { isEmailProviderConfigured, isEmailSendingEnabled } from '../integrations/email.ts';
import { isGoogleSheetsConfigured } from '../integrations/sheets.ts';
import { realtimeBus } from '../lib/eventBus.ts';
import {
  enqueueJob,
  getQueueStats,
  processNextJob,
  type BackgroundJobType,
} from '../lib/jobs.ts';
import { computeKpiSummary } from '../lib/kpi.ts';
import { computeServerReportHash } from '../lib/mappers.ts';
import { evaluateT06DrChecks } from '../lib/opsChecks.ts';
import { buildModulesAggregation, getRealtimeSheetsFeed } from '../lib/realtimeDashboard.ts';
import { redisDelKeys, redisGetJson, redisSetJson } from '../lib/redis.ts';
import { getStorageBackendName } from '../lib/storage.ts';
import { canManageSettings, canReviewCards, resolveActor } from '../middleware/actor.ts';
import { wrapRouterAsync } from '../middleware/errorHandler.ts';
import { mapAuditRowToSheetShape, mapPtwRowToSheetShape } from './operations.ts';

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

    const siteId = actor.siteId === 'ALL' ? 'MM-434' : actor.siteId;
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
    if (actor.siteId !== 'ALL' && existing.siteId !== actor.siteId) {
      return res.status(403).json({ error: '403 Forbidden: ขอบเขตแท่นไม่ตรงกับคิวงานนี้', code: 'RBAC_FORBIDDEN' });
    }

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

  return wrapRouterAsync(router);
}

export function createTelemetryRouter(): Router {
  const router = Router();
  router.use(requireDatabase);

  // Short-lived micro-cache (3s) to coalesce concurrent real-time dashboard polls; invalidated instantly on SSE events (Redis + in-memory)
  const realtimeCache = new Map<
    string,
    { expiresAt: number; etag: string; payload: Record<string, unknown> }
  >();
  realtimeBus.subscribe(() => {
    const keysToDrop = Array.from(realtimeCache.keys()).map((k) => `rt:dash:${k}`);
    realtimeCache.clear();
    if (keysToDrop.length > 0) {
      void redisDelKeys(keysToDrop);
    }
  });

  // GET /api/telemetry/stream — Server-Sent Events (SSE) real-time push stream (P3)
  router.get('/stream', (req, res) => {
    const actor = resolveActor(req);
    if (actor.role === 'it_settings') {
      return res.status(403).json({ error: '403 Forbidden: IT Settings แยกสิทธิ์จากสตรีมข้อมูล SSHE' });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    res.write(
      `event: connected\ndata: ${JSON.stringify({
        status: 'connected',
        site_scope: actor.siteId,
        server_time: new Date().toISOString(),
      })}\n\n`
    );

    const unsubscribe = realtimeBus.subscribe((evt) => {
      if (actor.siteId !== 'ALL' && evt.siteId && evt.siteId !== actor.siteId) return;
      res.write(`event: update\ndata: ${JSON.stringify(evt)}\n\n`);
    });

    const heartbeat = setInterval(() => {
      res.write(`event: ping\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      res.end();
    });
    return;
  });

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

  // GET /api/telemetry/dr-check — Blueprint Page 8 (T06) Disaster Recovery & Safety Verification (aggregate metadata only, no card PII)
  router.get('/dr-check', async (req, res) => {
    const actor = resolveActor(req);
    if (!canManageSettings(actor)) {
      return res.status(403).json({ error: '403 Forbidden: เฉพาะ SSHE Admin หรือ IT Settings Admin เท่านั้นที่รัน T06 DR Check ได้' });
    }

    const db = getDb();
    const [cardsCnt, revsCnt, actsCnt, rptsCnt, filesRows, cardFileRefs, approvedReports] = await Promise.all([
      db.select({ c: sql<number>`count(*)::int` }).from(socCards),
      db.select({ c: sql<number>`count(*)::int` }).from(socRevisions),
      db.select({ c: sql<number>`count(*)::int` }).from(actionItems),
      db.select({ c: sql<number>`count(*)::int` }).from(reportPackages),
      db.select({ fileId: socFiles.fileId }).from(socFiles),
      db.select({ socId: socCards.socId, fileId: socCards.fileId }).from(socCards),
      db.select().from(reportPackages),
    ]);

    const knownFileIds = new Set(filesRows.map((f) => f.fileId));
    let orphanFileRefs = 0;
    for (const row of cardFileRefs) {
      if (row.fileId && /^FILE-\d{4}-[0-9A-F]{8}$/.test(row.fileId) && !knownFileIds.has(row.fileId)) {
        orphanFileRefs++;
      }
    }

    let corruptedReportHashes = 0;
    for (const rpt of approvedReports) {
      if (rpt.status === 'Approved') {
        const expected = computeServerReportHash({
          cadence: rpt.cadence,
          period_label: rpt.periodLabel,
          included_soc_ids: rpt.includedSocIds,
          recipient_list: rpt.recipientList,
          summary_note: rpt.summaryNote,
          include_pdf_attachment: rpt.includePdfAttachment,
        });
        if (rpt.approvalHash !== expected) {
          corruptedReportHashes++;
        }
      }
    }

    const drReport = evaluateT06DrChecks({
      emailSendingEnabled: isEmailSendingEnabled(),
      orphanFileRefs,
      corruptedReportHashes,
      cardsCount: cardsCnt[0]?.c ?? 0,
      revisionsCount: revsCnt[0]?.c ?? 0,
      actionsCount: actsCnt[0]?.c ?? 0,
      reportsCount: rptsCnt[0]?.c ?? 0,
    });

    return res.json({
      ...drReport,
      integrations: {
        google_sheets_configured: isGoogleSheetsConfigured(),
        email_provider_configured: isEmailProviderConfigured(),
        email_sending_enabled: isEmailSendingEnabled(),
        storage_backend: getStorageBackendName(),
      },
      checked_at: new Date().toISOString(),
    });
  });

  // GET /api/telemetry/realtime-dashboard — Unified real-time SSHE Operations + PTW + SOC Pending + Audit List telemetry
  router.get('/realtime-dashboard', async (req, res) => {
    const actor = resolveActor(req);
    if (actor.role === 'it_settings') {
      return res.status(403).json({ error: '403 Forbidden: IT Settings แยกสิทธิ์จากข้อมูลแดชบอร์ด SSHE' });
    }

    const startedAt = Date.now();
    const requestedSite = String(req.query.site || 'ALL').trim().toUpperCase();
    const effectiveSite =
      actor.siteId !== 'ALL'
        ? actor.siteId
        : requestedSite === 'MM-434' || requestedSite === 'RIG-BRAVO'
        ? requestedSite
        : 'ALL';
    const requestedShift = String(req.query.shift || 'ALL').trim();
    const effectiveShift =
      requestedShift === 'Day' || requestedShift === 'Night' ? requestedShift : 'ALL';
    const forceRefresh = req.query.refresh === '1';
    const cacheKey = `${effectiveSite}|${effectiveShift}`;

    if (!forceRefresh) {
      const memHit = realtimeCache.get(cacheKey);
      if (memHit && memHit.expiresAt > Date.now()) {
        res.setHeader('ETag', memHit.etag);
        res.setHeader('Cache-Control', 'private, no-cache');
        if (req.headers['if-none-match'] === memHit.etag) {
          return res.status(304).end();
        }
        return res.json(memHit.payload);
      }
      const redisHit = await redisGetJson<{ etag: string; payload: Record<string, unknown> }>(`rt:dash:${cacheKey}`);
      if (redisHit) {
        realtimeCache.set(cacheKey, {
          expiresAt: Date.now() + 3_000,
          etag: redisHit.etag,
          payload: redisHit.payload,
        });
        res.setHeader('ETag', redisHit.etag);
        res.setHeader('Cache-Control', 'private, no-cache');
        if (req.headers['if-none-match'] === redisHit.etag) {
          return res.status(304).end();
        }
        return res.json(redisHit.payload);
      }
    }

    const db = getDb();
    const [cardRows, queueStats, sheetsFeed, dbPtwRows, dbAuditRows] = await Promise.all([
      db
        .select({
          socId: socCards.socId,
          reportDate: socCards.reportDate,
          shift: socCards.shift,
          siteId: socCards.siteId,
          locationId: socCards.locationId,
          language: socCards.language,
          status: socCards.status,
          category: socCards.category,
          suggestedCategory: socCards.suggestedCategory,
          severity: socCards.severity,
          suggestedSeverity: socCards.suggestedSeverity,
          approvedEn: socCards.approvedEn,
          translationDraft: socCards.translationDraft,
          immediateActionEn: socCards.immediateActionEn,
          reviewerName: socCards.reviewerName,
          revision: socCards.revision,
          syncStatus: socCards.syncStatus,
          observedAt: socCards.observedAt,
        })
        .from(socCards)
        .where(effectiveSite !== 'ALL' ? eq(socCards.siteId, effectiveSite) : undefined)
        .orderBy(desc(socCards.observedAt))
        .limit(1000),
      getQueueStats(),
      getRealtimeSheetsFeed(forceRefresh),
      db
        .select()
        .from(ptwPermits)
        .where(effectiveSite !== 'ALL' ? eq(ptwPermits.siteId, effectiveSite) : undefined)
        .orderBy(desc(ptwPermits.issueDate), desc(ptwPermits.createdAt))
        .limit(500),
      db
        .select()
        .from(auditFindings)
        .where(effectiveSite !== 'ALL' ? eq(auditFindings.siteId, effectiveSite) : undefined)
        .orderBy(desc(auditFindings.auditDate), desc(auditFindings.createdAt))
        .limit(500),
    ]);

    const filteredCards = cardRows.filter(
      (c) => effectiveShift === 'ALL' || c.shift === effectiveShift
    );
    const scopedSocIdList = filteredCards.map((c) => c.socId);
    const scopedActions =
      scopedSocIdList.length > 0
        ? await db.select().from(actionItems).where(inArray(actionItems.socId, scopedSocIdList)).limit(1000)
        : [];

    const mergedFeed = {
      ...sheetsFeed,
      synced_at:
        dbPtwRows.length > 0 || dbAuditRows.length > 0
          ? `pg-${dbPtwRows.length}-${dbAuditRows.length}-${dbPtwRows[0]?.updatedAt?.getTime() || 0}-${dbAuditRows[0]?.updatedAt?.getTime() || 0}`
          : sheetsFeed.synced_at,
      ptw: dbPtwRows.length > 0 ? dbPtwRows.map(mapPtwRowToSheetShape) : sheetsFeed.ptw,
      audit_list:
        dbAuditRows.length > 0 ? dbAuditRows.map(mapAuditRowToSheetShape) : sheetsFeed.audit_list,
    };

    const dbLatencyMs = Date.now() - startedAt;
    const todayIso = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const approvedCards = filteredCards.filter(
      (c) => c.status === '06_approved' || c.status === '07_report_approved'
    );
    const openActions = scopedActions.filter((a) => a.status !== 'Closed');
    const overdueActions = openActions.filter((a) => a.dueDate < todayIso);

    const catMap = new Map<string, { total: number; highCrit: number }>();
    const sevMap: Record<string, { total: number; day: number; night: number }> = {
      Critical: { total: 0, day: 0, night: 0 },
      High: { total: 0, day: 0, night: 0 },
      Medium: { total: 0, day: 0, night: 0 },
      Low: { total: 0, day: 0, night: 0 },
    };
    const dailyMap = new Map<string, { date: string; total: number; day: number; night: number }>();

    for (const c of approvedCards) {
      const cat = c.category || c.suggestedCategory || 'Uncategorized';
      const sev = c.severity || c.suggestedSeverity || 'Medium';
      const isHc = sev === 'Critical' || sev === 'High';
      const prevCat = catMap.get(cat) || { total: 0, highCrit: 0 };
      prevCat.total++;
      if (isHc) prevCat.highCrit++;
      catMap.set(cat, prevCat);

      if (!sevMap[sev]) sevMap[sev] = { total: 0, day: 0, night: 0 };
      sevMap[sev].total++;
      if (c.shift === 'Day') sevMap[sev].day++;
      else sevMap[sev].night++;

      const prevDay = dailyMap.get(c.reportDate) || { date: c.reportDate, total: 0, day: 0, night: 0 };
      prevDay.total++;
      if (c.shift === 'Day') prevDay.day++;
      else prevDay.night++;
      dailyMap.set(c.reportDate, prevDay);
    }

    const modules = buildModulesAggregation({
      feed: mergedFeed,
      siteFilter: effectiveSite,
      shiftFilter: effectiveShift,
      todayIso,
    });

    const payload = {
      server_time: new Date().toISOString(),
      db_latency_ms: dbLatencyMs,
      ops_storage: dbPtwRows.length > 0 || dbAuditRows.length > 0 ? 'postgres' : 'snapshot',
      sse_enabled: true,
      filters: { site: effectiveSite, shift: effectiveShift },
      soc_live: {
        total_cards: filteredCards.length,
        approved_cards: approvedCards.length,
        day_cards: approvedCards.filter((c) => c.shift === 'Day').length,
        night_cards: approvedCards.filter((c) => c.shift === 'Night').length,
        high_critical: (sevMap.Critical?.total || 0) + (sevMap.High?.total || 0),
        critical: sevMap.Critical?.total || 0,
        high: sevMap.High?.total || 0,
        positive_count: approvedCards.filter((c) => c.category === 'Positive Observation').length,
        actions_total: scopedActions.length,
        actions_open: openActions.length,
        actions_closed: scopedActions.length - openActions.length,
        actions_overdue: overdueActions.length,
        worker_queue: queueStats,
        by_category: Array.from(catMap.entries())
          .map(([label, v]) => ({ label, total: v.total, high_crit: v.highCrit }))
          .sort((a, b) => b.total - a.total),
        by_severity: ['Critical', 'High', 'Medium', 'Low'].map((sev) => ({
          severity: sev,
          ...sevMap[sev],
        })),
        daily_trend: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
        recent_cards: approvedCards.slice(0, 200).map((c) => ({
          soc_id: c.socId,
          report_date: c.reportDate,
          shift: c.shift,
          site_id: c.siteId,
          location_id: c.locationId,
          language: c.language.toUpperCase(),
          category: c.category || c.suggestedCategory || '—',
          severity: c.severity || c.suggestedSeverity || 'Medium',
          summary: c.approvedEn || c.translationDraft,
          immediate_action: c.immediateActionEn || 'Pending clarification',
          reviewer: c.reviewerName || '—',
          revision: `r${c.revision}`,
          sync_status: c.syncStatus,
        })),
      },
      modules,
    };

    const fingerprint = crypto
      .createHash('sha1')
      .update(
        JSON.stringify({
          soc: payload.soc_live,
          ptw: modules.ptw.total,
          pending: modules.soc_pending.total,
          audit: modules.audit_list.total,
          synced: modules.sheets_synced_at,
        })
      )
      .digest('hex')
      .slice(0, 16);
    const etag = `W/"rt-${fingerprint}"`;
    if (realtimeCache.size > 20) realtimeCache.clear();
    realtimeCache.set(cacheKey, {
      expiresAt: Date.now() + 3_000,
      etag,
      payload,
    });
    void redisSetJson(`rt:dash:${cacheKey}`, { etag, payload }, 5);

    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'private, no-cache');
    if (!forceRefresh && req.headers['if-none-match'] === etag) {
      return res.status(304).end();
    }
    return res.json(payload);
  });

  return wrapRouterAsync(router);
}
