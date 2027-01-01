import crypto from 'crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { detectNegationTerms } from '../../src/lib/cer.ts';
import { getDb, getPool, isDatabaseConfigured } from '../db/client.ts';
import {
  actionItems,
  backgroundJobs,
  glossaryTerms,
  reportPackages,
  socCards,
  socFiles,
  type DbBackgroundJob,
} from '../db/schema.ts';
import { renderReportHtml, sendApprovedReportEmail } from '../integrations/email.ts';
import { syncCardAndActionsToSheets } from '../integrations/sheets.ts';
import { runGeminiOcr, runGeminiTranslate } from './ai.ts';
import { computeServerReportHash, recordSystemEvent } from './mappers.ts';
import { readPrivateFileBuffer } from './storage.ts';

export type BackgroundJobType = 'ocr_card' | 'translate_card' | 'sheets_sync' | 'report_dispatch';

export interface QueueStats {
  queued: number;
  processing: number;
  completed: number;
  failed: number;
  dead_letter: number;
}

export function computeBackoffMs(attempt: number, baseMs = 5_000, maxMs = 5 * 60_000): number {
  const safeAttempt = Math.max(1, Math.floor(attempt));
  return Math.min(maxMs, baseMs * Math.pow(2, safeAttempt - 1));
}

export function shouldDeadLetter(attempts: number, maxAttempts: number): boolean {
  return attempts >= Math.max(1, maxAttempts);
}

export async function enqueueJob(params: {
  jobType: BackgroundJobType;
  socId?: string;
  siteId?: string;
  dedupeKey?: string;
  priority?: number;
  maxAttempts?: number;
  payload?: Record<string, unknown>;
}): Promise<{ job: DbBackgroundJob; deduplicated: boolean }> {
  const db = getDb();

  if (params.dedupeKey) {
    const [existing] = await db
      .select()
      .from(backgroundJobs)
      .where(eq(backgroundJobs.dedupeKey, params.dedupeKey))
      .limit(1);
    if (existing) {
      return { job: existing, deduplicated: true };
    }
  }

  const jobId = `JOB-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const [inserted] = await db
    .insert(backgroundJobs)
    .values({
      jobId,
      dedupeKey: params.dedupeKey ?? null,
      jobType: params.jobType,
      socId: params.socId ?? null,
      siteId: params.siteId || 'MM-434',
      status: 'queued',
      priority: params.priority ?? 0,
      payload: params.payload ?? {},
      attempts: 0,
      maxAttempts: params.maxAttempts ?? 3,
      nextRunAt: new Date(),
    })
    .returning();

  return { job: inserted, deduplicated: false };
}

/**
 * Atomically claims the next due job using PostgreSQL FOR UPDATE SKIP LOCKED.
 * Safe for multiple concurrent worker replicas without double-processing.
 */
export async function claimNextJob(): Promise<DbBackgroundJob | null> {
  if (!isDatabaseConfigured()) return null;

  const pool = getPool();
  const res = await pool.query(
    `
    UPDATE background_jobs
    SET
      status = 'processing',
      attempts = attempts + 1,
      started_at = NOW(),
      updated_at = NOW()
    WHERE job_id = (
      SELECT job_id
      FROM background_jobs
      WHERE status = 'queued' AND next_run_at <= NOW()
      ORDER BY priority DESC, created_at ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING *
    `
  );

  if (res.rows.length === 0) return null;
  const r = res.rows[0];
  return {
    jobId: r.job_id,
    dedupeKey: r.dedupe_key,
    jobType: r.job_type,
    socId: r.soc_id,
    siteId: r.site_id,
    status: r.status,
    priority: r.priority,
    payload: r.payload || {},
    result: r.result,
    attempts: r.attempts,
    maxAttempts: r.max_attempts,
    nextRunAt: new Date(r.next_run_at),
    startedAt: r.started_at ? new Date(r.started_at) : null,
    completedAt: r.completed_at ? new Date(r.completed_at) : null,
    durationMs: r.duration_ms,
    lastError: r.last_error,
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
  };
}

async function executeJob(job: DbBackgroundJob): Promise<Record<string, unknown>> {
  const db = getDb();

  if (job.jobType === 'ocr_card') {
    if (!job.socId) throw new Error('Missing socId on ocr_card job');
    const [card] = await db.select().from(socCards).where(eq(socCards.socId, job.socId)).limit(1);
    if (!card) throw new Error(`Card ${job.socId} not found`);
    if (!card.fileId) throw new Error(`Card ${job.socId} has no attached file_id for OCR`);

    const [file] = await db.select().from(socFiles).where(eq(socFiles.fileId, card.fileId)).limit(1);
    if (!file) throw new Error(`File ${card.fileId} not found in soc_files`);

    const binary = await readPrivateFileBuffer(file.storageBackend, file.storageKey);
    const glossary = await db.select().from(glossaryTerms);

    const ocr = await runGeminiOcr({
      mimeType: file.mimeType,
      base64Data: binary.toString('base64'),
      language: card.language,
      glossary,
    });

    await db
      .update(socCards)
      .set({
        rawText: ocr.raw_text || card.rawText,
        confirmedText: card.confirmedText || ocr.raw_text,
        immediateAction: card.immediateAction || ocr.immediate_action_detected || '',
        illegibleFlag: Boolean(ocr.illegible_flag),
        blurWarning: Boolean(ocr.blur_warning),
        modelVersion: ocr.model_version,
        negationAlert: detectNegationTerms(ocr.raw_text || card.rawText),
        status: card.status === '02_received' ? '03_pending_confirm' : card.status,
        updatedAt: new Date(),
      })
      .where(eq(socCards.socId, card.socId));

    await recordSystemEvent(db, {
      actor: 'system/worker',
      event_type: 'ocr_run',
      soc_id: card.socId,
      duration_ms: ocr.duration_ms,
      cost_thb: ocr.cost_thb,
    });

    return {
      model_version: ocr.model_version,
      illegible_flag: ocr.illegible_flag,
      blur_warning: ocr.blur_warning,
      duration_ms: ocr.duration_ms,
      cost_thb: ocr.cost_thb,
    };
  }

  if (job.jobType === 'translate_card') {
    if (!job.socId) throw new Error('Missing socId on translate_card job');
    const [card] = await db.select().from(socCards).where(eq(socCards.socId, job.socId)).limit(1);
    if (!card) throw new Error(`Card ${job.socId} not found`);

    const glossary = await db.select().from(glossaryTerms);
    const tr = await runGeminiTranslate({
      confirmedText: card.confirmedText || card.rawText,
      immediateAction: card.immediateAction,
      language: card.language,
      glossary,
    });

    const mergedNegations = Array.from(
      new Set([...(card.negationAlert || []), ...(tr.negation_terms_found || [])])
    );

    await db
      .update(socCards)
      .set({
        translationDraft: tr.translation_draft,
        immediateActionEn: tr.immediate_action_en,
        suggestedCategory: tr.suggested_category,
        suggestedSeverity: tr.suggested_severity,
        modelVersion: tr.model_version,
        negationAlert: mergedNegations,
        updatedAt: new Date(),
      })
      .where(eq(socCards.socId, card.socId));

    await recordSystemEvent(db, {
      actor: 'system/worker',
      event_type: 'translate_run',
      soc_id: card.socId,
      duration_ms: tr.duration_ms,
      cost_thb: tr.cost_thb,
    });

    return {
      suggested_category: tr.suggested_category,
      suggested_severity: tr.suggested_severity,
      duration_ms: tr.duration_ms,
      cost_thb: tr.cost_thb,
    };
  }

  if (job.jobType === 'sheets_sync') {
    if (!job.socId) throw new Error('Missing socId on sheets_sync job');
    const [card] = await db.select().from(socCards).where(eq(socCards.socId, job.socId)).limit(1);
    if (!card) throw new Error(`Card ${job.socId} not found`);

    const relatedActions = await db
      .select()
      .from(actionItems)
      .where(eq(actionItems.socId, card.socId));

    const t0 = Date.now();
    const now = new Date();
    const syncOutcome = await syncCardAndActionsToSheets(card, relatedActions, now.toISOString());
    const durationMs = Date.now() - t0;

    await db
      .update(socCards)
      .set({
        syncStatus: 'synced',
        syncedAt: now,
        syncAttempts: card.syncAttempts + 1,
        syncError: null,
        updatedAt: now,
      })
      .where(eq(socCards.socId, card.socId));

    await recordSystemEvent(db, {
      actor: 'system/worker',
      event_type: 'sheets_sync',
      soc_id: card.socId,
      duration_ms: durationMs,
      cost_thb: 0.02,
    });

    return {
      soc_id: card.socId,
      revision: card.revision,
      mode: syncOutcome.mode,
      card_operation: syncOutcome.cardOperation || 'staged',
      actions_synced: syncOutcome.actionsSynced,
      synced_at: now.toISOString(),
    };
  }

  if (job.jobType === 'report_dispatch') {
    const reportId = String(job.payload.report_id || '');
    if (!reportId) throw new Error('Missing report_id on report_dispatch job');

    const [report] = await db
      .select()
      .from(reportPackages)
      .where(eq(reportPackages.reportId, reportId))
      .limit(1);
    if (!report) throw new Error(`Report ${reportId} not found`);

    // Double-check T04 Approval Hash Gate inside worker before dispatching
    const currentHash = computeServerReportHash({
      cadence: report.cadence,
      period_label: report.periodLabel,
      included_soc_ids: report.includedSocIds,
      recipient_list: report.recipientList,
      summary_note: report.summaryNote,
      include_pdf_attachment: report.includePdfAttachment,
    });
    if (report.status !== 'Approved' || report.approvalHash !== currentHash) {
      throw new Error('APPROVAL_HASH_MISMATCH: report modified after approval');
    }

    const includedCards =
      report.includedSocIds.length > 0
        ? await db.select().from(socCards).where(inArray(socCards.socId, report.includedSocIds))
        : [];
    const includedActions =
      report.includedSocIds.length > 0
        ? await db.select().from(actionItems).where(inArray(actionItems.socId, report.includedSocIds))
        : [];

    const html = renderReportHtml(report, includedCards, includedActions);
    const payloadReplyTo = typeof job.payload?.reply_to === 'string' ? job.payload.reply_to : undefined;
    const payloadCc = Array.isArray(job.payload?.cc)
      ? job.payload.cc.filter((item): item is string => typeof item === 'string')
      : undefined;
    const dispatch = await sendApprovedReportEmail({
      report,
      html,
      replyTo: payloadReplyTo,
      cc: payloadCc,
    });

    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(reportPackages)
        .set({
          status: 'Sent',
          sentAt: now,
          providerId: dispatch.provider_id,
          providerStatus: dispatch.provider_status,
          updatedAt: now,
        })
        .where(eq(reportPackages.reportId, report.reportId));

      if (report.includedSocIds.length > 0) {
        await tx
          .update(socCards)
          .set({ status: '07_report_approved', updatedAt: now })
          .where(and(inArray(socCards.socId, report.includedSocIds), eq(socCards.status, '06_approved')));
      }
    });

    await recordSystemEvent(db, {
      actor: 'system/worker',
      event_type: 'report_send',
      cost_thb: dispatch.mode === 'resend' ? 0.05 : 0,
    });

    return {
      report_id: report.reportId,
      provider_id: dispatch.provider_id,
      provider_status: dispatch.provider_status,
      mode: dispatch.mode,
    };
  }

  throw new Error(`Unsupported job type: ${job.jobType}`);
}

export async function processNextJob(): Promise<{
  processed: boolean;
  jobId?: string;
  status?: string;
  error?: string;
}> {
  const job = await claimNextJob();
  if (!job) return { processed: false };

  const startedAt = Date.now();
  const db = getDb();

  try {
    const result = await executeJob(job);
    const durationMs = Date.now() - startedAt;

    await db
      .update(backgroundJobs)
      .set({
        status: 'completed',
        result,
        durationMs,
        completedAt: new Date(),
        lastError: null,
        updatedAt: new Date(),
      })
      .where(eq(backgroundJobs.jobId, job.jobId));

    return { processed: true, jobId: job.jobId, status: 'completed' };
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    const errorMessage = err instanceof Error ? err.message : 'Unknown worker error';
    const isDead = shouldDeadLetter(job.attempts, job.maxAttempts);
    const backoffMs = computeBackoffMs(job.attempts);
    const nextRunAt = new Date(Date.now() + backoffMs);

    await db
      .update(backgroundJobs)
      .set({
        status: isDead ? 'dead_letter' : 'queued',
        durationMs,
        lastError: errorMessage.slice(0, 500),
        nextRunAt: isDead ? job.nextRunAt : nextRunAt,
        updatedAt: new Date(),
      })
      .where(eq(backgroundJobs.jobId, job.jobId));

    // Blueprint Page 6 Safety Rule: if AI OCR fails permanently, NEVER guess or auto-approve.
    // Flag card for human transcription so original evidence stays untouched.
    if (isDead && job.socId && job.jobType === 'ocr_card') {
      await db
        .update(socCards)
        .set({
          needsHumanTranscribe: true,
          status: '03_pending_confirm',
          updatedAt: new Date(),
        })
        .where(eq(socCards.socId, job.socId));
    }

    if (job.socId && job.jobType === 'sheets_sync') {
      await db
        .update(socCards)
        .set({
          syncStatus: 'failed',
          syncAttempts: job.attempts,
          syncError: errorMessage.slice(0, 300),
          updatedAt: new Date(),
        })
        .where(eq(socCards.socId, job.socId));
    }

    await recordSystemEvent(db, {
      actor: 'system/worker',
      event_type: job.jobType === 'ocr_card' ? 'ocr_run' : job.jobType === 'translate_card' ? 'translate_run' : 'sheets_sync',
      soc_id: job.socId ?? undefined,
      duration_ms: durationMs,
      error_code: isDead ? 'WORKER_DEAD_LETTER' : 'WORKER_RETRY_SCHEDULED',
    });

    return {
      processed: true,
      jobId: job.jobId,
      status: isDead ? 'dead_letter' : 'requeued',
      error: errorMessage,
    };
  }
}

export async function getQueueStats(): Promise<QueueStats> {
  const empty: QueueStats = { queued: 0, processing: 0, completed: 0, failed: 0, dead_letter: 0 };
  if (!isDatabaseConfigured()) return empty;
  try {
    const db = getDb();
    const rows = await db
      .select({
        status: backgroundJobs.status,
        count: sql<number>`count(*)::int`,
      })
      .from(backgroundJobs)
      .groupBy(backgroundJobs.status);

    for (const r of rows) {
      if (r.status in empty) {
        empty[r.status as keyof QueueStats] = r.count;
      }
    }
    return empty;
  } catch {
    return empty;
  }
}

// === Embedded Background Worker Loop ===
let workerTimer: ReturnType<typeof setInterval> | null = null;
let workerTickBusy = false;

export function isEmbeddedWorkerEnabled(): boolean {
  return process.env.WORKER_EMBEDDED !== 'false';
}

export function isWorkerRunning(): boolean {
  return workerTimer !== null;
}

export function startWorkerLoop(): void {
  if (workerTimer || !isDatabaseConfigured()) return;
  const pollMs = Math.max(1000, Number(process.env.WORKER_POLL_MS || 4000));

  workerTimer = setInterval(() => {
    if (workerTickBusy) return;
    workerTickBusy = true;
    processNextJob()
      .catch((err) => console.error('[SMART SOC Worker Tick Error]', err))
      .finally(() => {
        workerTickBusy = false;
      });
  }, pollMs);

  console.log(`SMART SOC Background Worker started (poll=${pollMs}ms)`);
}

export function stopWorkerLoop(): void {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}
