import crypto from 'crypto';
import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, requireDatabase } from '../db/client.ts';
import { auditFindings, ptwPermits } from '../db/schema.ts';
import { realtimeBus } from '../lib/eventBus.ts';
import { recordSystemEvent } from '../lib/mappers.ts';
import { canReviewCards, resolveActor } from '../middleware/actor.ts';
import { wrapRouterAsync } from '../middleware/errorHandler.ts';

export const createPtwSchema = z.object({
  issue_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  shift: z.enum(['Day', 'Night']).default('Day'),
  site_id: z.string().trim().min(2).max(40).default('MM-434'),
  location_id: z.string().trim().min(2).max(40).default('LOC-A-PD01'),
  permit_type: z.enum([
    'Cold Work',
    'Hot Work',
    'Working at Height',
    'Lifting Operations',
    'Electrical / LOTO',
    'Confined Space',
    'Pressure Testing',
  ]),
  work_description: z.string().trim().min(4).max(1000),
  performing_authority: z.string().trim().min(2).max(120),
  area_authority: z.string().trim().min(2).max(120).default('Chanchai Aksorndet HSE Team Lead'),
  simops_conflict: z.enum(['No', 'Checked / Mitigated', 'Hold - Review']).default('No'),
  isolation_loto: z
    .enum(['Not Required', 'Required & Verified', 'Pending Verification'])
    .default('Not Required'),
  status: z.enum(['Active', 'Approved', 'Pending Sign-off', 'Suspended', 'Closed']).default('Pending Sign-off'),
});

export const patchPtwSchema = z.object({
  status: z.enum(['Active', 'Approved', 'Pending Sign-off', 'Suspended', 'Closed']).optional(),
  simops_conflict: z.enum(['No', 'Checked / Mitigated', 'Hold - Review']).optional(),
  isolation_loto: z.enum(['Not Required', 'Required & Verified', 'Pending Verification']).optional(),
  area_authority: z.string().trim().min(2).max(120).optional(),
});

export const createAuditSchema = z.object({
  audit_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  site_id: z.string().trim().min(2).max(40).default('MM-434'),
  area_zone: z.string().trim().min(2).max(120),
  audit_type: z.string().trim().min(2).max(120),
  checklist_ref: z.string().trim().min(2).max(60).optional(),
  finding_type: z.enum(['Compliant', 'Observation', 'Minor Non-Conformance', 'Major Non-Conformance']),
  finding_description: z.string().trim().min(4).max(1200),
  risk_rating: z.enum(['Low', 'Medium', 'High', 'Critical']).default('Medium'),
  auditor: z.string().trim().min(2).max(120).optional(),
  action_owner: z.string().trim().min(2).max(120),
  status: z.enum(['Open', 'In Progress', 'Pending Verify', 'Closed', 'Overdue']).default('Open'),
});

export const patchAuditSchema = z.object({
  status: z.enum(['Open', 'In Progress', 'Pending Verify', 'Closed', 'Overdue']).optional(),
  risk_rating: z.enum(['Low', 'Medium', 'High', 'Critical']).optional(),
  action_owner: z.string().trim().min(2).max(120).optional(),
});

export function mapPtwRowToSheetShape(row: typeof ptwPermits.$inferSelect): Record<string, string> {
  return {
    PTW_No: row.ptwNo,
    Issue_Date: row.issueDate,
    Shift: row.shift,
    Site_ID: row.siteId,
    Location_ID: row.locationId,
    Permit_Type: row.permitType,
    Work_Description: row.workDescription,
    Performing_Authority: row.performingAuthority,
    Area_Authority: row.areaAuthority,
    SIMOPS_Conflict: row.simopsConflict,
    Isolation_LOTO: row.isolationLoto,
    Status: row.status,
  };
}

export function mapAuditRowToSheetShape(row: typeof auditFindings.$inferSelect): Record<string, string> {
  return {
    Audit_ID: row.auditId,
    Audit_Date: row.auditDate,
    Site_ID: row.siteId,
    Area_Zone: row.areaZone,
    Audit_Type: row.auditType,
    Checklist_Ref: row.checklistRef,
    Finding_Type: row.findingType,
    Finding_Description: row.findingDescription,
    Risk_Rating: row.riskRating,
    Auditor: row.auditor,
    Action_Owner: row.actionOwner,
    Status: row.status,
  };
}

export function createOperationsRouter(): Router {
  const router = Router();
  router.use(requireDatabase);

  // ==================== PTW PERMITS ====================
  router.get('/ptw', async (req, res) => {
    const actor = resolveActor(req);
    if (actor.role === 'it_settings') {
      return res.status(403).json({ error: '403 Forbidden: IT Settings แยกสิทธิ์จากข้อมูล PTW' });
    }

    const statusFilter = String(req.query.status || '').trim();
    const conditions = [];
    if (actor.siteId !== 'ALL') conditions.push(eq(ptwPermits.siteId, actor.siteId));
    if (statusFilter) conditions.push(eq(ptwPermits.status, statusFilter));

    const db = getDb();
    const rows = await db
      .select()
      .from(ptwPermits)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(ptwPermits.issueDate), desc(ptwPermits.createdAt))
      .limit(500);

    return res.json({ ptw: rows.map(mapPtwRowToSheetShape), count: rows.length });
  });

  router.post('/ptw', async (req, res) => {
    const actor = resolveActor(req);
    if (actor.role === 'it_settings' || actor.role === 'executive') {
      return res.status(403).json({ error: '403 Forbidden: บทบาทนี้ไม่สามารถออกใบ PTW ได้' });
    }

    const parsed = createPtwSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'ข้อมูล PTW ไม่ถูกต้อง', details: parsed.error.flatten().fieldErrors });
    }

    const todayIso = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const yymm = todayIso.slice(2, 7).replace('-', '');
    const ptwNo = `PTW-${yymm}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const siteId = actor.siteId !== 'ALL' ? actor.siteId : parsed.data.site_id;

    const db = getDb();
    const [created] = await db
      .insert(ptwPermits)
      .values({
        ptwNo,
        issueDate: parsed.data.issue_date || todayIso,
        shift: parsed.data.shift,
        siteId,
        locationId: parsed.data.location_id,
        permitType: parsed.data.permit_type,
        workDescription: parsed.data.work_description,
        performingAuthority: parsed.data.performing_authority,
        areaAuthority: parsed.data.area_authority,
        simopsConflict: parsed.data.simops_conflict,
        isolationLoto: parsed.data.isolation_loto,
        status: parsed.data.simops_conflict === 'Hold - Review' ? 'Suspended' : parsed.data.status,
      })
      .returning();

    realtimeBus.publish({ topic: 'ptw', action: 'created', id: created.ptwNo, siteId: created.siteId });
    void recordSystemEvent(db, { actor: actor.id, event_type: 'ptw_create', soc_id: created.ptwNo }).catch(() => undefined);

    return res.status(201).json({ ptw: mapPtwRowToSheetShape(created) });
  });

  router.patch('/ptw/:ptwNo', async (req, res) => {
    const actor = resolveActor(req);
    if (!canReviewCards(actor)) {
      return res.status(403).json({ error: '403 Forbidden: เฉพาะทีม SSHE Reviewer / Admin เท่านั้นที่อัปเดตสถานะ PTW ได้' });
    }

    const parsed = patchPtwSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'ข้อมูลอัปเดต PTW ไม่ถูกต้อง', details: parsed.error.flatten().fieldErrors });
    }

    const db = getDb();
    const [existing] = await db
      .select()
      .from(ptwPermits)
      .where(eq(ptwPermits.ptwNo, req.params.ptwNo))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'ไม่พบใบอนุญาต PTW ที่ระบุ' });
    if (actor.siteId !== 'ALL' && existing.siteId !== actor.siteId) {
      return res.status(403).json({ error: '403 Forbidden: ขอบเขตแท่นไม่ตรงกับใบ PTW นี้' });
    }

    const [updated] = await db
      .update(ptwPermits)
      .set({
        status: parsed.data.status ?? existing.status,
        simopsConflict: parsed.data.simops_conflict ?? existing.simopsConflict,
        isolationLoto: parsed.data.isolation_loto ?? existing.isolationLoto,
        areaAuthority: parsed.data.area_authority ?? existing.areaAuthority,
        updatedAt: new Date(),
      })
      .where(eq(ptwPermits.ptwNo, existing.ptwNo))
      .returning();

    realtimeBus.publish({ topic: 'ptw', action: 'updated', id: updated.ptwNo, siteId: updated.siteId });
    return res.json({ ptw: mapPtwRowToSheetShape(updated) });
  });

  // ==================== AUDIT FINDINGS ====================
  router.get('/audits', async (req, res) => {
    const actor = resolveActor(req);
    if (actor.role === 'it_settings') {
      return res.status(403).json({ error: '403 Forbidden: IT Settings แยกสิทธิ์จากข้อมูล Audit' });
    }

    const statusFilter = String(req.query.status || '').trim();
    const conditions = [];
    if (actor.siteId !== 'ALL') conditions.push(eq(auditFindings.siteId, actor.siteId));
    if (statusFilter) conditions.push(eq(auditFindings.status, statusFilter));

    const db = getDb();
    const rows = await db
      .select()
      .from(auditFindings)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(auditFindings.auditDate), desc(auditFindings.createdAt))
      .limit(500);

    return res.json({ audits: rows.map(mapAuditRowToSheetShape), count: rows.length });
  });

  router.post('/audits', async (req, res) => {
    const actor = resolveActor(req);
    if (!canReviewCards(actor)) {
      return res.status(403).json({ error: '403 Forbidden: เฉพาะทีม SSHE Reviewer / Admin เท่านั้นที่บันทึกรายการ Audit ได้' });
    }

    const parsed = createAuditSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'ข้อมูล Audit ไม่ถูกต้อง', details: parsed.error.flatten().fieldErrors });
    }

    const todayIso = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const yymm = todayIso.slice(2, 7).replace('-', '');
    const auditId = `AUD-${yymm}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const siteId = actor.siteId !== 'ALL' ? actor.siteId : parsed.data.site_id;
    const prefix = parsed.data.audit_type.slice(0, 3).toUpperCase().replace(/[^A-Z]/g, 'X');

    const db = getDb();
    const [created] = await db
      .insert(auditFindings)
      .values({
        auditId,
        auditDate: parsed.data.audit_date || todayIso,
        siteId,
        areaZone: parsed.data.area_zone,
        auditType: parsed.data.audit_type,
        checklistRef: parsed.data.checklist_ref || `CHK-${prefix}-LIVE`,
        findingType: parsed.data.finding_type,
        findingDescription: parsed.data.finding_description,
        riskRating: parsed.data.risk_rating,
        auditor: parsed.data.auditor || actor.name,
        actionOwner: parsed.data.action_owner,
        status: parsed.data.finding_type === 'Compliant' ? 'Closed' : parsed.data.status,
      })
      .returning();

    realtimeBus.publish({ topic: 'audit', action: 'created', id: created.auditId, siteId: created.siteId });
    void recordSystemEvent(db, { actor: actor.id, event_type: 'audit_create', soc_id: created.auditId }).catch(() => undefined);

    return res.status(201).json({ audit: mapAuditRowToSheetShape(created) });
  });

  router.patch('/audits/:auditId', async (req, res) => {
    const actor = resolveActor(req);
    if (!canReviewCards(actor)) {
      return res.status(403).json({ error: '403 Forbidden: เฉพาะทีม SSHE Reviewer / Admin เท่านั้นที่อัปเดตสถานะ Audit ได้' });
    }

    const parsed = patchAuditSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'ข้อมูลอัปเดต Audit ไม่ถูกต้อง', details: parsed.error.flatten().fieldErrors });
    }

    const db = getDb();
    const [existing] = await db
      .select()
      .from(auditFindings)
      .where(eq(auditFindings.auditId, req.params.auditId))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'ไม่พบรายการ Audit ที่ระบุ' });
    if (actor.siteId !== 'ALL' && existing.siteId !== actor.siteId) {
      return res.status(403).json({ error: '403 Forbidden: ขอบเขตแท่นไม่ตรงกับรายการ Audit นี้' });
    }

    const [updated] = await db
      .update(auditFindings)
      .set({
        status: parsed.data.status ?? existing.status,
        riskRating: parsed.data.risk_rating ?? existing.riskRating,
        actionOwner: parsed.data.action_owner ?? existing.actionOwner,
        updatedAt: new Date(),
      })
      .where(eq(auditFindings.auditId, existing.auditId))
      .returning();

    realtimeBus.publish({ topic: 'audit', action: 'updated', id: updated.auditId, siteId: updated.siteId });
    return res.json({ audit: mapAuditRowToSheetShape(updated) });
  });

  return wrapRouterAsync(router);
}
