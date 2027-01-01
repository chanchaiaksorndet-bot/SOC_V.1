import crypto from 'crypto';
import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, requireDatabase } from '../db/client.ts';
import { actionItems, reportPackages, socCards } from '../db/schema.ts';
import { parseReportHtmlLanguage, renderReportHtml, sendApprovedReportEmail } from '../integrations/email.ts';
import { realtimeBus } from '../lib/eventBus.ts';
import { enqueueJob } from '../lib/jobs.ts';
import { computeServerReportHash, mapReportToDto, recordSystemEvent } from '../lib/mappers.ts';
import { canManageReports, resolveActor } from '../middleware/actor.ts';
import { wrapRouterAsync } from '../middleware/errorHandler.ts';

const createReportSchema = z.object({
  cadence: z.enum(['Daily', 'Weekly', 'Monthly']),
  period_label: z.string().trim().min(2).max(160),
  included_soc_ids: z.array(z.string().trim().min(1)).min(1),
  recipient_list: z.array(z.string().email()).min(1),
  summary_note: z.string().trim().max(3000).default(''),
  include_pdf_attachment: z.boolean().default(true),
});

const patchReportSchema = z.object({
  included_soc_ids: z.array(z.string().trim().min(1)).optional(),
  recipient_list: z.array(z.string().email()).optional(),
  summary_note: z.string().trim().max(3000).optional(),
  include_pdf_attachment: z.boolean().optional(),
});

const sendReportBodySchema = z
  .object({
    async: z.boolean().optional(),
    reply_to: z.string().trim().email().optional(),
    cc: z.array(z.string().trim().email()).max(20).optional(),
  })
  .optional();

export function createReportsRouter(): Router {
  const router = Router();
  router.use(requireDatabase);

  router.get('/', async (req, res) => {
    const actor = resolveActor(req);
    if (actor.role === 'crew' || actor.role === 'it_settings') {
      return res.status(403).json({ error: '403 Forbidden: หน้ารายงานสงวนสิทธิ์เฉพาะทีม SSHE และผู้บริหาร' });
    }

    const db = getDb();
    const rows = await db
      .select()
      .from(reportPackages)
      .where(actor.siteId !== 'ALL' ? eq(reportPackages.siteId, actor.siteId) : undefined)
      .orderBy(desc(reportPackages.createdAt));

    return res.json({ reports: rows.map(mapReportToDto) });
  });

  // GET /api/reports/:reportId/preview — Formal HTML report preview for Admin verification / Print-to-PDF
  router.get('/:reportId/preview', async (req, res) => {
    const actor = resolveActor(req);
    if (actor.role === 'crew' || actor.role === 'it_settings') {
      return res.status(403).json({ error: '403 Forbidden: หน้ารายงานสงวนสิทธิ์เฉพาะทีม SSHE และผู้บริหาร' });
    }

    const db = getDb();
    const [report] = await db
      .select()
      .from(reportPackages)
      .where(eq(reportPackages.reportId, req.params.reportId))
      .limit(1);
    if (!report) return res.status(404).json({ error: 'ไม่พบรายงาน' });
    if (actor.siteId !== 'ALL' && report.siteId !== actor.siteId) {
      return res.status(403).json({ error: '403 Forbidden: ขอบเขตแท่นไม่ตรงกับรายงานนี้' });
    }

    const [includedCards, includedActions] = await Promise.all([
      report.includedSocIds.length > 0
        ? db.select().from(socCards).where(inArray(socCards.socId, report.includedSocIds))
        : Promise.resolve([]),
      report.includedSocIds.length > 0
        ? db.select().from(actionItems).where(inArray(actionItems.socId, report.includedSocIds))
        : Promise.resolve([]),
    ]);

    const lang = parseReportHtmlLanguage(req.query.lang);
    const html = renderReportHtml(report, includedCards, includedActions, lang);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(html);
  });

  router.post('/', async (req, res) => {
    const actor = resolveActor(req);
    if (!canManageReports(actor)) {
      return res.status(403).json({ error: '403 Forbidden: เฉพาะ SSHE Admin / Reviewer เท่านั้นที่สร้างรายงานได้' });
    }

    const parsed = createReportSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'ข้อมูลร่างรายงานไม่ถูกต้อง', details: parsed.error.flatten().fieldErrors });
    }

    const db = getDb();
    const yymm = new Date().toISOString().slice(2, 7).replace('-', '');
    const reportId = `RPT-${yymm}-${parsed.data.cadence[0]}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const siteId = actor.siteId === 'ALL' ? 'MM-434' : actor.siteId;

    // Verify all included SOC cards exist, belong to actor's site scope, and are SSHE-approved
    const matchedCards = await db
      .select({ socId: socCards.socId, siteId: socCards.siteId, status: socCards.status })
      .from(socCards)
      .where(inArray(socCards.socId, parsed.data.included_soc_ids));

    const validIds = new Set(
      matchedCards
        .filter(
          (c) =>
            (actor.siteId === 'ALL' || c.siteId === actor.siteId) &&
            (c.status === '06_approved' || c.status === '07_report_approved')
        )
        .map((c) => c.socId)
    );
    const invalidIds = parsed.data.included_soc_ids.filter((id) => !validIds.has(id));
    if (invalidIds.length > 0) {
      return res.status(400).json({
        error: `มีบัตรที่ไม่อยู่ในขอบเขตแท่นหรือยังไม่ผ่านการอนุมัติ SSHE: ${invalidIds.slice(0, 5).join(', ')}`,
        code: 'INVALID_REPORT_CARDS',
      });
    }

    const [created] = await db
      .insert(reportPackages)
      .values({
        reportId,
        cadence: parsed.data.cadence,
        siteId,
        periodLabel: parsed.data.period_label,
        reportVersion: 1,
        includedSocIds: parsed.data.included_soc_ids,
        recipientList: parsed.data.recipient_list,
        summaryNote: parsed.data.summary_note,
        includePdfAttachment: parsed.data.include_pdf_attachment,
        status: 'Draft',
      })
      .returning();

    return res.status(201).json({ report: mapReportToDto(created) });
  });

  // PATCH /api/reports/:reportId — T04 Approval Hash Gate invalidation on edit
  router.patch('/:reportId', async (req, res) => {
    const actor = resolveActor(req);
    if (!canManageReports(actor)) {
      return res.status(403).json({ error: '403 Forbidden: ไม่มีสิทธิ์แก้ไขรายงาน' });
    }

    const parsed = patchReportSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'ข้อมูลแก้ไขรายงานไม่ถูกต้อง', details: parsed.error.flatten().fieldErrors });
    }

    const db = getDb();
    const [existing] = await db
      .select()
      .from(reportPackages)
      .where(eq(reportPackages.reportId, req.params.reportId))
      .limit(1);

    if (!existing) return res.status(404).json({ error: 'ไม่พบรายงาน' });
    if (actor.siteId !== 'ALL' && existing.siteId !== actor.siteId) {
      return res.status(403).json({ error: '403 Forbidden: ขอบเขตแท่นไม่ตรงกับรายงานนี้' });
    }
    if (existing.status === 'Sent' || existing.status === 'Cancelled') {
      return res.status(409).json({ error: 'ไม่สามารถแก้ไขรายงานที่ส่งหรือยกเลิกไปแล้ว' });
    }

    const nextIncluded = parsed.data.included_soc_ids ?? existing.includedSocIds;
    if (parsed.data.included_soc_ids && parsed.data.included_soc_ids.length > 0) {
      const matchedCards = await db
        .select({ socId: socCards.socId, siteId: socCards.siteId, status: socCards.status })
        .from(socCards)
        .where(inArray(socCards.socId, parsed.data.included_soc_ids));
      const validIds = new Set(
        matchedCards
          .filter(
            (c) =>
              (actor.siteId === 'ALL' || c.siteId === existing.siteId) &&
              (c.status === '06_approved' || c.status === '07_report_approved')
          )
          .map((c) => c.socId)
      );
      const invalidIds = parsed.data.included_soc_ids.filter((id) => !validIds.has(id));
      if (invalidIds.length > 0) {
        return res.status(400).json({
          error: `มีบัตรที่ไม่อยู่ในขอบเขตแท่นหรือยังไม่ผ่านการอนุมัติ SSHE: ${invalidIds.slice(0, 5).join(', ')}`,
          code: 'INVALID_REPORT_CARDS',
        });
      }
    }
    const nextRecipients = parsed.data.recipient_list ?? existing.recipientList;
    const nextNote = parsed.data.summary_note ?? existing.summaryNote;
    const nextPdf = parsed.data.include_pdf_attachment ?? existing.includePdfAttachment;

    const nextHash = computeServerReportHash({
      cadence: existing.cadence,
      period_label: existing.periodLabel,
      included_soc_ids: nextIncluded,
      recipient_list: nextRecipients,
      summary_note: nextNote,
      include_pdf_attachment: nextPdf,
    });

    const approvalInvalidated =
      existing.status === 'Approved' && Boolean(existing.approvalHash) && nextHash !== existing.approvalHash;

    const [updated] = await db
      .update(reportPackages)
      .set({
        includedSocIds: nextIncluded,
        recipientList: nextRecipients,
        summaryNote: nextNote,
        includePdfAttachment: nextPdf,
        status: approvalInvalidated ? 'Draft' : existing.status,
        reportVersion: approvalInvalidated ? existing.reportVersion + 1 : existing.reportVersion,
        approvalHash: approvalInvalidated ? null : existing.approvalHash,
        approvedBy: approvalInvalidated ? null : existing.approvedBy,
        approvedAt: approvalInvalidated ? null : existing.approvedAt,
        updatedAt: new Date(),
      })
      .where(eq(reportPackages.reportId, existing.reportId))
      .returning();

    return res.json({
      report: mapReportToDto(updated),
      approval_invalidated: approvalInvalidated,
    });
  });

  // POST /api/reports/:reportId/approve — Lock SHA-256 hash of content + recipients + PDF flag
  router.post('/:reportId/approve', async (req, res) => {
    const actor = resolveActor(req);
    if (!canManageReports(actor)) {
      return res.status(403).json({ error: '403 Forbidden: ไม่มีสิทธิ์อนุมัติรายงาน' });
    }

    const db = getDb();
    const [existing] = await db
      .select()
      .from(reportPackages)
      .where(eq(reportPackages.reportId, req.params.reportId))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'ไม่พบรายงาน' });
    if (actor.siteId !== 'ALL' && existing.siteId !== actor.siteId) {
      return res.status(403).json({ error: '403 Forbidden: ขอบเขตแท่นไม่ตรงกับรายงานนี้', code: 'RBAC_FORBIDDEN' });
    }
    if (existing.includedSocIds.length === 0 || existing.recipientList.length === 0) {
      return res.status(400).json({ error: 'ต้องมีบัตรอย่างน้อย 1 ใบและผู้รับอย่างน้อย 1 รายชื่อ' });
    }

    const hash = computeServerReportHash({
      cadence: existing.cadence,
      period_label: existing.periodLabel,
      included_soc_ids: existing.includedSocIds,
      recipient_list: existing.recipientList,
      summary_note: existing.summaryNote,
      include_pdf_attachment: existing.includePdfAttachment,
    });

    const now = new Date();
    const [updated] = await db
      .update(reportPackages)
      .set({
        status: 'Approved',
        approvalHash: hash,
        approvedBy: actor.name,
        approvedAt: now,
        updatedAt: now,
      })
      .where(eq(reportPackages.reportId, existing.reportId))
      .returning();

    await recordSystemEvent(db, { actor: actor.id, event_type: 'report_approve' });
    realtimeBus.publish({ topic: 'report', action: 'updated', id: updated.reportId, siteId: updated.siteId });
    return res.json({ report: mapReportToDto(updated) });
  });

  // POST /api/reports/:reportId/send — Re-verifies SHA-256 hash before marking Sent (T04)
  router.post('/:reportId/send', async (req, res) => {
    const actor = resolveActor(req);
    if (!canManageReports(actor)) {
      return res.status(403).json({ error: '403 Forbidden: ไม่มีสิทธิ์ส่งรายงาน' });
    }

    const db = getDb();
    const [existing] = await db
      .select()
      .from(reportPackages)
      .where(eq(reportPackages.reportId, req.params.reportId))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'ไม่พบรายงาน' });
    if (actor.siteId !== 'ALL' && existing.siteId !== actor.siteId) {
      return res.status(403).json({ error: '403 Forbidden: ขอบเขตแท่นไม่ตรงกับรายงานนี้', code: 'RBAC_FORBIDDEN' });
    }

    const currentHash = computeServerReportHash({
      cadence: existing.cadence,
      period_label: existing.periodLabel,
      included_soc_ids: existing.includedSocIds,
      recipient_list: existing.recipientList,
      summary_note: existing.summaryNote,
      include_pdf_attachment: existing.includePdfAttachment,
    });

    if (existing.status !== 'Approved' || existing.approvalHash !== currentHash) {
      return res.status(409).json({
        error: 'เนื้อหา ไฟล์แนบ หรือรายชื่อผู้รับมีการเปลี่ยนแปลงหลังอนุมัติ — ต้องอนุมัติรายงานใหม่ก่อนส่ง (T04)',
        code: 'APPROVAL_HASH_MISMATCH',
      });
    }

    const parsedSend = sendReportBodySchema.safeParse(req.body);
    if (!parsedSend.success) {
      return res.status(400).json({
        error: 'ข้อมูลอีเมลผู้ส่ง/CC ไม่ถูกต้อง',
        details: parsedSend.error.flatten().fieldErrors,
      });
    }
    const sendOptions = parsedSend.data || {};

    if (sendOptions.async === true) {
      const { job, deduplicated } = await enqueueJob({
        jobType: 'report_dispatch',
        siteId: existing.siteId,
        dedupeKey: `report_dispatch:${existing.reportId}:v${existing.reportVersion}:${currentHash}`,
        priority: 8,
        payload: {
          report_id: existing.reportId,
          ...(sendOptions.reply_to ? { reply_to: sendOptions.reply_to } : {}),
          ...(sendOptions.cc && sendOptions.cc.length > 0 ? { cc: sendOptions.cc } : {}),
        },
      });
      return res.status(202).json({
        queued: true,
        deduplicated,
        job_id: job.jobId,
        report: mapReportToDto(existing),
      });
    }

    const [includedCards, includedActions] = await Promise.all([
      existing.includedSocIds.length > 0
        ? db.select().from(socCards).where(inArray(socCards.socId, existing.includedSocIds))
        : Promise.resolve([]),
      existing.includedSocIds.length > 0
        ? db.select().from(actionItems).where(inArray(actionItems.socId, existing.includedSocIds))
        : Promise.resolve([]),
    ]);

    const html = renderReportHtml(existing, includedCards, includedActions);
    const dispatch = await sendApprovedReportEmail({
      report: existing,
      html,
      replyTo: sendOptions.reply_to,
      cc: sendOptions.cc,
    });

    const now = new Date();
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(reportPackages)
        .set({
          status: 'Sent',
          sentAt: now,
          providerId: dispatch.provider_id,
          providerStatus: dispatch.provider_status,
          updatedAt: now,
        })
        .where(eq(reportPackages.reportId, existing.reportId))
        .returning();

      if (existing.includedSocIds.length > 0) {
        await tx
          .update(socCards)
          .set({ status: '07_report_approved', updatedAt: now })
          .where(
            and(
              inArray(socCards.socId, existing.includedSocIds),
              eq(socCards.status, '06_approved')
            )
          );
      }
      return row;
    });

    await recordSystemEvent(db, {
      actor: actor.id,
      event_type: 'report_send',
      cost_thb: dispatch.mode === 'resend' ? 0.05 : 0,
    });
    realtimeBus.publish({ topic: 'report', action: 'updated', id: updated.reportId, siteId: updated.siteId });
    return res.json({ report: mapReportToDto(updated), delivery_mode: dispatch.mode });
  });

  router.post('/:reportId/cancel', async (req, res) => {
    const actor = resolveActor(req);
    if (!canManageReports(actor)) {
      return res.status(403).json({ error: '403 Forbidden' });
    }

    const db = getDb();
    const [existing] = await db
      .select()
      .from(reportPackages)
      .where(eq(reportPackages.reportId, req.params.reportId))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'ไม่พบรายงาน' });
    if (actor.siteId !== 'ALL' && existing.siteId !== actor.siteId) {
      return res.status(403).json({ error: '403 Forbidden: ขอบเขตแท่นไม่ตรงกับรายงานนี้', code: 'RBAC_FORBIDDEN' });
    }

    const [updated] = await db
      .update(reportPackages)
      .set({ status: 'Cancelled', updatedAt: new Date() })
      .where(eq(reportPackages.reportId, existing.reportId))
      .returning();

    return res.json({ report: mapReportToDto(updated) });
  });

  return wrapRouterAsync(router);
}
