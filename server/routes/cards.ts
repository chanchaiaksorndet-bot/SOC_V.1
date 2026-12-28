import crypto from 'crypto';
import { Router } from 'express';
import { and, asc, desc, eq, ilike, inArray, like, or } from 'drizzle-orm';
import { z } from 'zod';
import {
  computeOffshoreReportDate,
  detectNegationTerms,
  hasNegationMismatch,
} from '../../src/lib/cer.ts';
import { getDb, requireDatabase } from '../db/client.ts';
import { actionItems, locations, socCards, socFiles, socRevisions, systemEvents } from '../db/schema.ts';
import { realtimeBus } from '../lib/eventBus.ts';
import { enqueueJob } from '../lib/jobs.ts';
import { mapActionToDto, mapCardToDto, recordSystemEvent } from '../lib/mappers.ts';
import { assertCardAccess, canManageSettings, canReviewCards, resolveActor } from '../middleware/actor.ts';
import { wrapRouterAsync } from '../middleware/errorHandler.ts';

export const createCardSchema = z.object({
  client_id: z.string().trim().min(4).max(120),
  location_id: z.string().trim().min(1).max(80),
  shift: z.enum(['Day', 'Night']),
  language: z.enum(['th', 'en', 'ms']),
  input_method: z.enum(['photo', 'pdf', 'handwriting', 'smart_form']),
  observed_at: z.string().datetime().optional(),
  raw_text: z.string().max(5000).default(''),
  immediate_action: z.string().max(1000).default(''),
  file_id: z.string().max(160).optional(),
  file_count: z.number().int().min(0).max(10).default(0),
  model_version: z.string().max(80).optional(),
  illegible_flag: z.boolean().optional(),
  blur_warning: z.boolean().optional(),
  async_ocr: z.boolean().optional(),
});

export const confirmCardSchema = z.object({
  confirmed_text: z.string().trim().max(5000),
  immediate_action: z.string().trim().max(1000).default(''),
  request_human_help: z.boolean().default(false),
  translation_draft: z.string().max(5000).optional(),
  immediate_action_en: z.string().max(1000).optional(),
  suggested_category: z.string().max(80).optional(),
  suggested_severity: z.enum(['Low', 'Medium', 'High', 'Critical']).optional(),
});

export const reviewCardSchema = z.object({
  expected_revision: z.number().int().min(1),
  decision: z.enum(['approve', 'return']),
  approved_en: z.string().trim().max(5000).optional(),
  category: z.string().trim().max(80).optional(),
  severity: z.enum(['Low', 'Medium', 'High', 'Critical']).optional(),
  return_reason: z.string().trim().max(1000).optional(),
  return_field: z.string().trim().max(160).optional(),
  ai_translation_accurate: z.boolean().optional(),
  ai_category_accurate: z.boolean().optional(),
  critical_error_caught: z.boolean().optional(),
});

export const reopenCardSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export const createActionSchema = z.object({
  description: z.string().trim().min(3).max(1000),
  owner: z.string().trim().min(2).max(160),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const updateActionSchema = z.object({
  status: z.enum(['Open', 'In Progress', 'Pending Verify', 'Closed']),
  evidence: z.string().trim().max(2000).optional(),
});

export function createCardsRouter(): Router {
  const router = Router();
  router.use(requireDatabase);

  // GET /api/cards — List cards within actor RBAC & site scope
  router.get('/', async (req, res) => {
    const actor = resolveActor(req);
    if (actor.role === 'it_settings') {
      return res.status(403).json({
        error: '403 Forbidden: สิทธิ์ผู้ดูแลบัญชี (Settings) ไม่ได้รับอนุญาตให้อ่านรายการบัตร SOC',
        code: 'RBAC_FORBIDDEN',
      });
    }

    const db = getDb();
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const shiftFilter = typeof req.query.shift === 'string' ? req.query.shift.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const rawLimit = Number(req.query.limit || 500);
    const limit = Number.isFinite(rawLimit) ? Math.min(500, Math.max(1, Math.floor(rawLimit))) : 500;
    const rawOffset = Number(req.query.offset || 0);
    const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;

    const conditions = [];
    if (actor.siteId !== 'ALL') {
      conditions.push(eq(socCards.siteId, actor.siteId));
    }
    if (actor.role === 'crew') {
      conditions.push(eq(socCards.authorId, actor.id));
    }
    if (statusFilter) {
      conditions.push(eq(socCards.status, statusFilter));
    }
    if (shiftFilter === 'Day' || shiftFilter === 'Night') {
      conditions.push(eq(socCards.shift, shiftFilter));
    }
    if (search) {
      const pattern = `%${search.replace(/[%_\\]/g, '\\$&')}%`;
      conditions.push(
        or(
          ilike(socCards.socId, pattern),
          ilike(socCards.confirmedText, pattern),
          ilike(socCards.rawText, pattern),
          ilike(socCards.approvedEn, pattern)
        )!
      );
    }

    const filtered = await db
      .select()
      .from(socCards)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(socCards.observedAt))
      .limit(limit)
      .offset(offset);

    const socIds = filtered.map((r) => r.socId);
    const revs =
      socIds.length > 0
        ? await db
            .select()
            .from(socRevisions)
            .where(inArray(socRevisions.socId, socIds))
            .orderBy(asc(socRevisions.id))
        : [];

    const revMap = new Map<string, typeof revs>();
    for (const rev of revs) {
      const list = revMap.get(rev.socId) || [];
      list.push(rev);
      revMap.set(rev.socId, list);
    }

    return res.json({
      cards: filtered.map((r) => mapCardToDto(r, revMap.get(r.socId) || [], actor)),
    });
  });

  // DELETE /api/cards/t05-cleanup — Admin-only safe cleanup strictly for synthetic T05 load-test cards (client_id LIKE 't05-%')
  router.delete('/t05-cleanup', async (req, res) => {
    const actor = resolveActor(req);
    if (!canManageSettings(actor)) {
      return res.status(403).json({ error: '403 Forbidden: เฉพาะ Admin / IT Settings เท่านั้นที่ล้างข้อมูลทดสอบ T05 ได้' });
    }

    const db = getDb();
    const deleted = await db.transaction(async (tx) => {
      const targetCards = await tx
        .select({ socId: socCards.socId })
        .from(socCards)
        .where(like(socCards.clientId, 't05-%'));

      const socIds = targetCards.map((c) => c.socId);
      if (socIds.length === 0) return 0;

      await tx.delete(systemEvents).where(inArray(systemEvents.socId, socIds));
      await tx.delete(socCards).where(like(socCards.clientId, 't05-%'));
      return socIds.length;
    });

    return res.json({ ok: true, deleted_t05_cards: deleted });
  });

  // GET /api/cards/:socId — Fetch single card with backend RBAC + IDOR logging (T04)
  router.get('/:socId', async (req, res) => {
    const actor = resolveActor(req);
    const db = getDb();
    const [card] = await db.select().from(socCards).where(eq(socCards.socId, req.params.socId)).limit(1);

    if (!card) {
      return res.status(404).json({ error: `ไม่พบบัตร ${req.params.socId}` });
    }

    const access = assertCardAccess(actor, card);
    if (!access.allowed) {
      await recordSystemEvent(db, {
        actor: actor.id,
        event_type: 'rbac_403',
        soc_id: card.socId,
        error_code: '403_FORBIDDEN_SCOPE',
      });
      return res.status(403).json({ error: access.reason, code: 'RBAC_FORBIDDEN' });
    }

    const history = await db
      .select()
      .from(socRevisions)
      .where(eq(socRevisions.socId, card.socId))
      .orderBy(asc(socRevisions.id));

    return res.json({ card: mapCardToDto(card, history, actor) });
  });

  // POST /api/cards — Create SOC Card with DB-enforced Idempotency by client_id (T03)
  router.post('/', async (req, res) => {
    const startedAt = Date.now();
    const actor = resolveActor(req);
    if (actor.role === 'it_settings') {
      return res.status(403).json({ error: '403 Forbidden: บัญชี IT Settings ไม่สามารถสร้างบัตร SOC ได้' });
    }

    const parsed = createCardSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'ข้อมูลบัตร SOC ไม่ถูกต้อง',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const body = parsed.data;
    const db = getDb();

    // Validate foreign key location_id upfront to return clean 400 instead of DB error
    const [locExists] = await db
      .select({ id: locations.id })
      .from(locations)
      .where(eq(locations.id, body.location_id))
      .limit(1);
    if (!locExists) {
      return res.status(400).json({
        error: `ไม่พบรหัสพื้นที่ ${body.location_id} ในฐานข้อมูล`,
        code: 'INVALID_LOCATION',
      });
    }

    const now = new Date();
    const observedIso = body.observed_at || now.toISOString();
    const reportDate = computeOffshoreReportDate(observedIso, body.shift);
    const yymm = reportDate.slice(2, 4) + reportDate.slice(5, 7);
    const shortRand = crypto.randomBytes(2).toString('hex').toUpperCase();
    const socId = `SOC-${yymm}-${shortRand}`;
    const siteId = actor.siteId === 'ALL' ? 'MM-434' : actor.siteId;
    const rawText = body.raw_text.trim();
    const negations = detectNegationTerms(rawText);

    // Atomic single-roundtrip idempotent insert (eliminates pre-SELECT race & reduces latency)
    const insertedRows = await db
      .insert(socCards)
      .values({
        socId,
        clientId: body.client_id,
        siteId,
        locationId: body.location_id,
        shift: body.shift,
        reportDate,
        observedAt: new Date(observedIso),
        submittedAt: now,
        authorId: actor.id,
        authorName: actor.name,
        language: body.language,
        inputMethod: body.input_method,
        status: body.async_ocr && body.file_id ? '02_received' : '03_pending_confirm',
        fileId: body.file_id ?? null,
        fileCount: body.file_count,
        rawText,
        confirmedText: rawText,
        immediateAction: body.immediate_action.trim(),
        modelVersion: body.model_version ?? null,
        illegibleFlag: Boolean(body.illegible_flag),
        blurWarning: Boolean(body.blur_warning),
        negationAlert: negations,
        revision: 1,
        syncStatus: 'not_queued',
        syncAttempts: 0,
      })
      .onConflictDoNothing({ target: socCards.clientId })
      .returning();

    // T03 Idempotency hit: client_id already existed in PostgreSQL
    if (insertedRows.length === 0) {
      const [existing] = await db
        .select()
        .from(socCards)
        .where(eq(socCards.clientId, body.client_id))
        .limit(1);

      if (!existing) {
        return res.status(500).json({ error: 'ไม่สามารถตรวจสอบบัตรเดิมได้ กรุณาลองใหม่' });
      }
      const access = assertCardAccess(actor, existing);
      if (!access.allowed) {
        return res.status(403).json({ error: access.reason, code: 'RBAC_FORBIDDEN' });
      }
      void recordSystemEvent(db, {
        actor: actor.id,
        event_type: 'idempotent_hit',
        soc_id: existing.socId,
        duration_ms: Date.now() - startedAt,
      }).catch(() => undefined);

      const history = await db
        .select()
        .from(socRevisions)
        .where(eq(socRevisions.socId, existing.socId))
        .orderBy(asc(socRevisions.id));
      return res.status(200).json({
        card: mapCardToDto(existing, history, actor),
        idempotent_hit: true,
      });
    }

    const inserted = insertedRows[0];
    const [revRows, , ocrJobResult] = await Promise.all([
      db
        .insert(socRevisions)
        .values({
          socId,
          revision: 1,
          actor: actor.name,
          action: 'created',
          note: `รับบัตรแล้ว (${body.input_method}) ออกรหัส ${socId}`,
          timestamp: now,
        })
        .returning(),
      body.file_id
        ? db.update(socFiles).set({ socId }).where(eq(socFiles.fileId, body.file_id))
        : Promise.resolve(),
      body.async_ocr && body.file_id
        ? enqueueJob({
            jobType: 'ocr_card',
            socId,
            siteId,
            dedupeKey: `ocr_card:${socId}`,
            priority: 5,
          })
        : Promise.resolve(null),
    ]);

    // Non-blocking telemetry log so client gets SOC ID immediately
    void recordSystemEvent(db, {
      actor: actor.id,
      event_type: 'card_submit',
      soc_id: socId,
      duration_ms: Date.now() - startedAt,
    }).catch(() => undefined);
    realtimeBus.publish({ topic: 'soc', action: 'created', id: socId, siteId });

    const queuedJobId = ocrJobResult?.job.jobId;
    return res.status(queuedJobId ? 202 : 201).json({
      card: mapCardToDto(inserted, revRows, actor),
      idempotent_hit: false,
      job_id: queuedJobId,
    });
  });

  // POST /api/cards/:socId/confirm — Author confirms source text before SSHE review
  router.post('/:socId/confirm', async (req, res) => {
    const startedAt = Date.now();
    const actor = resolveActor(req);
    const parsed = confirmCardSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'ข้อมูลยืนยันต้นฉบับไม่ถูกต้อง', details: parsed.error.flatten().fieldErrors });
    }

    const db = getDb();
    const [card] = await db.select().from(socCards).where(eq(socCards.socId, req.params.socId)).limit(1);
    if (!card) return res.status(404).json({ error: `ไม่พบบัตร ${req.params.socId}` });

    const access = assertCardAccess(actor, card);
    if (!access.allowed) {
      return res.status(403).json({ error: access.reason, code: 'RBAC_FORBIDDEN' });
    }

    const body = parsed.data;
    if (!body.request_human_help && !body.confirmed_text) {
      return res.status(400).json({ error: 'กรุณากรอกข้อความที่ยืนยันก่อนส่งต่อ' });
    }

    const now = new Date();
    const negations = detectNegationTerms(body.confirmed_text);

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(socCards)
        .set({
          confirmedText: body.confirmed_text,
          immediateAction: body.immediate_action,
          needsHumanTranscribe: body.request_human_help,
          status: '04_pending_review',
          translationDraft: body.translation_draft ?? card.translationDraft,
          immediateActionEn: body.immediate_action_en ?? card.immediateActionEn,
          suggestedCategory: body.suggested_category ?? card.suggestedCategory,
          suggestedSeverity: body.suggested_severity ?? card.suggestedSeverity,
          negationAlert: negations,
          returnReason: null,
          returnField: null,
          updatedAt: now,
        })
        .where(eq(socCards.socId, card.socId))
        .returning();

      await tx.insert(socRevisions).values({
        socId: card.socId,
        revision: row.revision,
        actor: actor.name,
        action: 'confirmed',
        note: body.request_human_help
          ? 'ส่งคิวคนช่วยอ่าน (ไม่เดาคำที่อ่านไม่ออก)'
          : 'ยืนยันต้นฉบับและส่งเข้าคิวตรวจ SSHE แล้ว',
        timestamp: now,
      });

      const history = await tx
        .select()
        .from(socRevisions)
        .where(eq(socRevisions.socId, card.socId))
        .orderBy(asc(socRevisions.id));

      return { row, history };
    });

    await recordSystemEvent(db, {
      actor: actor.id,
      event_type: 'card_confirm',
      soc_id: card.socId,
      duration_ms: Date.now() - startedAt,
    });

    return res.json({ card: mapCardToDto(updated.row, updated.history, actor) });
  });

  // POST /api/cards/:socId/review — Optimistic Locking (409) + Server-Side T02 Negation Guard (422)
  router.post('/:socId/review', async (req, res) => {
    const startedAt = Date.now();
    const actor = resolveActor(req);
    if (!canReviewCards(actor)) {
      return res.status(403).json({ error: '403 Forbidden: เฉพาะทีม SSHE เท่านั้นที่รับรองหรือส่งกลับบัตรได้' });
    }

    const parsed = reviewCardSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'ข้อมูลการตรวจรับรองไม่ถูกต้อง', details: parsed.error.flatten().fieldErrors });
    }

    const body = parsed.data;
    const db = getDb();
    const [card] = await db.select().from(socCards).where(eq(socCards.socId, req.params.socId)).limit(1);
    if (!card) return res.status(404).json({ error: `ไม่พบบัตร ${req.params.socId}` });

    const access = assertCardAccess(actor, card);
    if (!access.allowed) {
      return res.status(403).json({ error: access.reason, code: 'RBAC_FORBIDDEN' });
    }

    // Server-side T02 Negation Guard on approve
    if (body.decision === 'approve') {
      const finalEn = (body.approved_en || card.translationDraft || '').trim();
      if (!finalEn) {
        return res.status(400).json({ error: 'กรุณากรอกข้อความรายงานภาษาอังกฤษก่อนรับรอง' });
      }
      if (hasNegationMismatch(card.confirmedText || card.rawText, finalEn)) {
        return res.status(422).json({
          error: 'T02 Negation Guard: ตรวจพบการละคำปฏิเสธในฉบับแปลภาษาอังกฤษ (เช่น ขาด "not yet" / "not") กรุณาแก้ไขก่อนรับรอง',
          code: 'NEGATION_MISMATCH',
        });
      }
    } else if (!body.return_reason?.trim()) {
      return res.status(400).json({ error: 'กรุณาระบุเหตุผลที่ส่งกลับแก้ไข' });
    }

    const now = new Date();
    const nextRev = body.expected_revision + 1;

    // Optimistic locking atomic UPDATE guarded by WHERE soc_id = ? AND revision = expected_revision
    const result = await db.transaction(async (tx) => {
      const updatedRows = await tx
        .update(socCards)
        .set(
          body.decision === 'approve'
            ? {
                status: '06_approved',
                revision: nextRev,
                approvedEn: (body.approved_en || card.translationDraft).trim(),
                category: body.category || card.suggestedCategory || 'Equipment Integrity',
                severity: body.severity || card.suggestedSeverity || 'Medium',
                reviewerId: actor.id,
                reviewerName: actor.name,
                reviewedAt: now,
                aiTranslationAccurate: body.ai_translation_accurate ?? true,
                aiCategoryAccurate:
                  body.ai_category_accurate ?? (body.category === card.suggestedCategory),
                criticalErrorCaught: body.critical_error_caught ?? card.criticalErrorCaught,
                syncStatus: 'queued',
                updatedAt: now,
              }
            : {
                status: '05_returned',
                revision: nextRev,
                returnReason: body.return_reason!.trim(),
                returnField: body.return_field || 'รายละเอียดข้อสังเกต',
                reviewerId: actor.id,
                reviewerName: actor.name,
                reviewedAt: now,
                aiTranslationAccurate: body.ai_translation_accurate ?? card.aiTranslationAccurate,
                criticalErrorCaught: body.critical_error_caught ?? card.criticalErrorCaught,
                updatedAt: now,
              }
        )
        .where(and(eq(socCards.socId, card.socId), eq(socCards.revision, body.expected_revision)))
        .returning();

      if (updatedRows.length === 0) {
        const [latest] = await tx
          .select({ revision: socCards.revision })
          .from(socCards)
          .where(eq(socCards.socId, card.socId))
          .limit(1);
        return { conflict: true as const, currentRevision: latest?.revision ?? card.revision };
      }

      const row = updatedRows[0];
      await tx.insert(socRevisions).values({
        socId: card.socId,
        revision: nextRev,
        actor: actor.name,
        action: body.decision === 'approve' ? 'approved' : 'returned',
        note:
          body.decision === 'approve'
            ? `รับรองรุ่น r${nextRev} (${row.category} / ${row.severity}) และเข้าคิวซิงก์ชีต`
            : `ส่งกลับแก้ไข [${row.returnField}]: ${row.returnReason}`,
        timestamp: now,
      });

      const history = await tx
        .select()
        .from(socRevisions)
        .where(eq(socRevisions.socId, card.socId))
        .orderBy(asc(socRevisions.id));

      return { conflict: false as const, row, history };
    });

    if (result.conflict) {
      await recordSystemEvent(db, {
        actor: actor.id,
        event_type: 'conflict_409',
        soc_id: card.socId,
        duration_ms: Date.now() - startedAt,
        error_code: '409_REVISION_CONFLICT',
      });
      return res.status(409).json({
        error: `409 Conflict: บัตรนี้ถูกแก้ไขเป็นรุ่น r${result.currentRevision} แล้ว (หน้าจอของคุณกำลังเปิดรุ่น r${body.expected_revision}) กรุณาโหลดข้อมูลล่าสุดก่อนตรวจใหม่`,
        code: 'REVISION_CONFLICT',
        current_revision: result.currentRevision,
      });
    }

    await recordSystemEvent(db, {
      actor: actor.id,
      event_type: body.decision === 'approve' ? 'card_approve' : 'card_return',
      soc_id: card.socId,
      duration_ms: Date.now() - startedAt,
    });

    let syncJobId: string | undefined;
    if (body.decision === 'approve') {
      const { job } = await enqueueJob({
        jobType: 'sheets_sync',
        socId: card.socId,
        siteId: card.siteId,
        dedupeKey: `sheets_sync:${card.socId}:r${result.row.revision}`,
        priority: 2,
      });
      syncJobId = job.jobId;
    }

    realtimeBus.publish({ topic: 'soc', action: 'updated', id: card.socId, siteId: card.siteId });
    return res.json({
      card: mapCardToDto(result.row, result.history, actor),
      sync_job_id: syncJobId,
    });
  });

  // POST /api/cards/:socId/reopen — Open a new revision for an approved card (SSHE Reviewer/Admin only)
  router.post('/:socId/reopen', async (req, res) => {
    const actor = resolveActor(req);
    if (!canReviewCards(actor)) {
      return res.status(403).json({
        error: '403 Forbidden: เฉพาะทีม SSHE Reviewer / Admin เท่านั้นที่ขอเปิดรุ่นใหม่ของบัตรได้',
        code: 'RBAC_FORBIDDEN',
      });
    }

    const parsed = reopenCardSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'กรุณาระบุเหตุผลในการขอเปิดรุ่นใหม่ (อย่างน้อย 3 อักษร)' });
    }

    const db = getDb();
    const [card] = await db.select().from(socCards).where(eq(socCards.socId, req.params.socId)).limit(1);
    if (!card) return res.status(404).json({ error: `ไม่พบบัตร ${req.params.socId}` });

    const access = assertCardAccess(actor, card);
    if (!access.allowed) return res.status(403).json({ error: access.reason });

    if (card.status === '07_report_approved' && actor.role !== 'sshe_admin') {
      return res.status(403).json({
        error: '403 Forbidden: บัตรที่รวมอยู่ในรายงานที่อนุมัติแล้วต้องให้ SSHE Admin เท่านั้นเป็นผู้เปิดรุ่นใหม่',
        code: 'RBAC_FORBIDDEN',
      });
    }

    const now = new Date();
    const nextRev = card.revision + 1;
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(socCards)
        .set({ status: '04_pending_review', revision: nextRev, updatedAt: now })
        .where(eq(socCards.socId, card.socId))
        .returning();

      await tx.insert(socRevisions).values({
        socId: card.socId,
        revision: nextRev,
        actor: actor.name,
        action: 'reopened',
        note: `ขอเปิดรุ่นใหม่ r${nextRev}: ${parsed.data.reason}`,
        timestamp: now,
      });

      const history = await tx
        .select()
        .from(socRevisions)
        .where(eq(socRevisions.socId, card.socId))
        .orderBy(asc(socRevisions.id));

      return { row, history };
    });

    return res.json({ card: mapCardToDto(updated.row, updated.history, actor) });
  });

  // GET /api/cards/:socId/actions — List follow-up actions for a card
  router.get('/:socId/actions', async (req, res) => {
    const actor = resolveActor(req);
    const db = getDb();
    const [card] = await db.select().from(socCards).where(eq(socCards.socId, req.params.socId)).limit(1);
    if (!card) return res.status(404).json({ error: `ไม่พบบัตร ${req.params.socId}` });

    const access = assertCardAccess(actor, card);
    if (!access.allowed) return res.status(403).json({ error: access.reason });

    const rows = await db
      .select()
      .from(actionItems)
      .where(eq(actionItems.socId, card.socId))
      .orderBy(desc(actionItems.createdAt));

    return res.json({ actions: rows.map(mapActionToDto) });
  });

  // POST /api/cards/:socId/actions — Create follow-up corrective action (separate from Card approval)
  router.post('/:socId/actions', async (req, res) => {
    const actor = resolveActor(req);
    if (!canReviewCards(actor)) {
      return res.status(403).json({ error: '403 Forbidden: เฉพาะทีม SSHE เท่านั้นที่สร้างงานแก้ไขได้' });
    }

    const parsed = createActionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'ข้อมูลงานแก้ไขไม่ถูกต้อง', details: parsed.error.flatten().fieldErrors });
    }

    const db = getDb();
    const [card] = await db.select().from(socCards).where(eq(socCards.socId, req.params.socId)).limit(1);
    if (!card) return res.status(404).json({ error: `ไม่พบบัตร ${req.params.socId}` });

    const access = assertCardAccess(actor, card);
    if (!access.allowed) return res.status(403).json({ error: access.reason });

    const yymm = new Date().toISOString().slice(2, 7).replace('-', '');
    const actionId = `ACT-${yymm}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const [inserted] = await db
      .insert(actionItems)
      .values({
        actionId,
        socId: card.socId,
        description: parsed.data.description,
        owner: parsed.data.owner,
        dueDate: parsed.data.due_date,
        status: 'Open',
      })
      .returning();

    await enqueueJob({
      jobType: 'sheets_sync',
      socId: card.socId,
      siteId: card.siteId,
      priority: 1,
      payload: { action_id: inserted.actionId },
    });

    return res.status(201).json({ action: mapActionToDto(inserted) });
  });

  return wrapRouterAsync(router);
}

export function createActionsRouter(): Router {
  const router = Router();
  router.use(requireDatabase);

  // PATCH /api/actions/:actionId — Update action status / verification evidence
  router.patch('/:actionId', async (req, res) => {
    const actor = resolveActor(req);
    if (!canReviewCards(actor)) {
      return res.status(403).json({ error: '403 Forbidden: เฉพาะทีม SSHE เท่านั้นที่ปรับสถานะงานแก้ไขได้' });
    }

    const parsed = updateActionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'ข้อมูลสถานะงานแก้ไขไม่ถูกต้อง' });
    }

    const db = getDb();
    const [existing] = await db
      .select()
      .from(actionItems)
      .where(eq(actionItems.actionId, req.params.actionId))
      .limit(1);
    if (!existing) return res.status(404).json({ error: `ไม่พบงานแก้ไข ${req.params.actionId}` });

    const [card] = await db.select().from(socCards).where(eq(socCards.socId, existing.socId)).limit(1);
    if (card) {
      const access = assertCardAccess(actor, card);
      if (!access.allowed) return res.status(403).json({ error: access.reason });
    }

    const now = new Date();
    const [updated] = await db
      .update(actionItems)
      .set({
        status: parsed.data.status,
        evidence: parsed.data.evidence !== undefined ? parsed.data.evidence : existing.evidence,
        verifiedBy: parsed.data.status === 'Closed' ? actor.name : existing.verifiedBy,
        verifiedAt: parsed.data.status === 'Closed' ? now : existing.verifiedAt,
      })
      .where(eq(actionItems.actionId, existing.actionId))
      .returning();

    if (card) {
      await enqueueJob({
        jobType: 'sheets_sync',
        socId: card.socId,
        siteId: card.siteId,
        priority: 1,
        payload: { action_id: updated.actionId, status: updated.status },
      });
    }

    return res.json({ action: mapActionToDto(updated) });
  });

  return wrapRouterAsync(router);
}
