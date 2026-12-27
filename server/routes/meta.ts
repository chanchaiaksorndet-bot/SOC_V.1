import crypto from 'crypto';
import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, requireDatabase } from '../db/client.ts';
import { glossaryTerms, locations, recipients, systemEvents } from '../db/schema.ts';
import { mapEventToDto } from '../lib/mappers.ts';
import { canManageSettings, resolveActor } from '../middleware/actor.ts';

const glossarySchema = z.object({
  term: z.string().trim().min(1).max(80),
  th: z.string().trim().min(1).max(160),
  en: z.string().trim().min(1).max(160),
  ms: z.string().trim().min(1).max(160),
  context: z.string().trim().max(400).default(''),
});

const locationSchema = z.object({
  site_id: z.string().trim().min(2).max(40),
  zone_group: z.enum(['Rig', 'รอบแท่น', 'Supply Vessel']),
  sub_area_th: z.string().trim().min(1).max(160),
  sub_area_en: z.string().trim().min(1).max(160),
  sub_area_ms: z.string().trim().min(1).max(160),
  code: z.string().trim().min(2).max(20),
});

const recipientSchema = z.object({
  name: z.string().trim().min(1).max(120),
  role: z.string().trim().min(1).max(120),
  email: z.string().email(),
  site_id: z.string().trim().min(2).max(40),
  cadences: z.array(z.enum(['Daily', 'Weekly', 'Monthly'])).min(1),
});

export function createMetaRouter(): Router {
  const router = Router();
  router.use(requireDatabase);

  // Glossary
  router.get('/glossary', async (_req, res) => {
    const db = getDb();
    const rows = await db.select().from(glossaryTerms).orderBy(desc(glossaryTerms.createdAt));
    return res.json({
      glossary: rows.map((g) => ({
        id: g.id,
        term: g.term,
        th: g.th,
        en: g.en,
        ms: g.ms,
        context: g.context,
        approvedBy: g.approvedBy,
      })),
    });
  });

  router.post('/glossary', async (req, res) => {
    const actor = resolveActor(req);
    if (!canManageSettings(actor)) return res.status(403).json({ error: '403 Forbidden' });
    const parsed = glossarySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'ข้อมูลคลังศัพท์ไม่ถูกต้อง' });

    const db = getDb();
    const id = `gl-${crypto.randomBytes(4).toString('hex')}`;
    const [row] = await db
      .insert(glossaryTerms)
      .values({ id, ...parsed.data, approvedBy: actor.name })
      .returning();

    return res.status(201).json({
      entry: {
        id: row.id,
        term: row.term,
        th: row.th,
        en: row.en,
        ms: row.ms,
        context: row.context,
        approvedBy: row.approvedBy,
      },
    });
  });

  router.delete('/glossary/:id', async (req, res) => {
    const actor = resolveActor(req);
    if (!canManageSettings(actor)) return res.status(403).json({ error: '403 Forbidden' });
    const db = getDb();
    await db.delete(glossaryTerms).where(eq(glossaryTerms.id, req.params.id));
    return res.status(204).send();
  });

  // Locations
  router.get('/locations', async (_req, res) => {
    const db = getDb();
    const rows = await db.select().from(locations);
    return res.json({
      locations: rows.map((l) => ({
        id: l.id,
        siteId: l.siteId,
        zoneGroup: l.zoneGroup,
        subAreaTh: l.subAreaTh,
        subAreaEn: l.subAreaEn,
        subAreaMs: l.subAreaMs,
        code: l.code,
      })),
    });
  });

  router.post('/locations', async (req, res) => {
    const actor = resolveActor(req);
    if (!canManageSettings(actor)) return res.status(403).json({ error: '403 Forbidden' });
    const parsed = locationSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'ข้อมูลพื้นที่ไม่ถูกต้อง' });

    const db = getDb();
    const id = `LOC-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const [row] = await db
      .insert(locations)
      .values({
        id,
        siteId: parsed.data.site_id,
        zoneGroup: parsed.data.zone_group,
        subAreaTh: parsed.data.sub_area_th,
        subAreaEn: parsed.data.sub_area_en,
        subAreaMs: parsed.data.sub_area_ms,
        code: parsed.data.code.toUpperCase(),
      })
      .returning();

    return res.status(201).json({
      location: {
        id: row.id,
        siteId: row.siteId,
        zoneGroup: row.zoneGroup,
        subAreaTh: row.subAreaTh,
        subAreaEn: row.subAreaEn,
        subAreaMs: row.subAreaMs,
        code: row.code,
      },
    });
  });

  // Recipients
  router.get('/recipients', async (req, res) => {
    const actor = resolveActor(req);
    if (actor.role === 'crew') return res.status(403).json({ error: '403 Forbidden' });
    const db = getDb();
    const rows = await db.select().from(recipients);
    return res.json({
      recipients: rows.map((r) => ({
        id: r.id,
        name: r.name,
        role: r.role,
        email: r.email,
        site_id: r.siteId,
        cadences: r.cadences,
      })),
    });
  });

  router.post('/recipients', async (req, res) => {
    const actor = resolveActor(req);
    if (!canManageSettings(actor)) return res.status(403).json({ error: '403 Forbidden' });
    const parsed = recipientSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'ข้อมูลผู้รับรายงานไม่ถูกต้อง' });

    const db = getDb();
    const id = `rec-${crypto.randomBytes(4).toString('hex')}`;
    const [row] = await db
      .insert(recipients)
      .values({
        id,
        name: parsed.data.name,
        role: parsed.data.role,
        email: parsed.data.email,
        siteId: parsed.data.site_id,
        cadences: parsed.data.cadences,
      })
      .returning();

    return res.status(201).json({
      recipient: {
        id: row.id,
        name: row.name,
        role: row.role,
        email: row.email,
        site_id: row.siteId,
        cadences: row.cadences,
      },
    });
  });

  router.delete('/recipients/:id', async (req, res) => {
    const actor = resolveActor(req);
    if (!canManageSettings(actor)) return res.status(403).json({ error: '403 Forbidden' });
    const db = getDb();
    await db.delete(recipients).where(eq(recipients.id, req.params.id));
    return res.status(204).send();
  });

  // Non-PII System Events (AI & System KPI Dashboard)
  router.get('/events', async (req, res) => {
    const actor = resolveActor(req);
    if (actor.role === 'it_settings') return res.status(403).json({ error: '403 Forbidden' });
    const db = getDb();
    const rows = await db.select().from(systemEvents).orderBy(desc(systemEvents.eventTime)).limit(200);
    return res.json({ events: rows.map(mapEventToDto) });
  });

  return router;
}
