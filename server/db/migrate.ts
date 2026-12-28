import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { inArray, sql } from 'drizzle-orm';
import {
  DEMO_USERS,
  INITIAL_ACTIONS,
  INITIAL_EVENTS,
  INITIAL_GLOSSARY,
  INITIAL_LOCATIONS,
  INITIAL_RECIPIENTS,
  buildInitialCards,
  buildInitialReports,
} from '../../src/data/seedData.ts';
import { hashPassword } from '../lib/auth.ts';
import { getDb, isDatabaseConfigured } from './client.ts';
import {
  actionItems,
  auditFindings,
  glossaryTerms,
  locations,
  ptwPermits,
  recipients,
  reportPackages,
  socCards,
  socRevisions,
  systemEvents,
  users,
} from './schema.ts';

const PILOT_USER_EMAILS: Record<string, string> = {
  'usr-crew-01': 'somchai@rig-alpha.offshore.local',
  'usr-sshe-01': 'napawan@rig-alpha.offshore.local',
  'usr-admin-01': 'wichai@rig-alpha.offshore.local',
  'usr-exec-01': 'piyapong@offshore.local',
  'usr-it-01': 'kittiphop@rig-alpha.offshore.local',
  'usr-crew-bravo': 'ahmad@rig-bravo.offshore.local',
};

export async function ensurePilotUsersSeeded(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  const db = getDb();
  const existingUsers = await db.select({ count: sql<number>`count(*)::int` }).from(users);
  if ((existingUsers[0]?.count ?? 0) > 0) return;

  const defaultPass = (process.env.DEMO_DEFAULT_PASSWORD || 'SmartSoc#2026').trim();
  const pwHash = hashPassword(defaultPass);

  await db
    .insert(users)
    .values(
      DEMO_USERS.map((u) => ({
        id: u.id,
        email: PILOT_USER_EMAILS[u.id] || `${u.id}@offshore.local`,
        name: u.name,
        role: u.role,
        siteId: u.siteId,
        shift: u.shift,
        passwordHash: pwHash,
        isActive: true,
      }))
    )
    .onConflictDoNothing();
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function isDemoSeedingAllowed(): boolean {
  if (process.env.NODE_ENV !== 'production') return true;
  return process.env.ALLOW_DEMO_SEED === 'true';
}

/**
 * Runs Drizzle SQL migrations on server startup when DATABASE_URL is configured.
 * Demo/mockup seeding is strictly gated by `isDemoSeedingAllowed()` so clean Production
 * databases are never populated with synthetic demo accounts or mockup cards unintentionally.
 */
export async function ensureDatabaseReady(): Promise<void> {
  if (!isDatabaseConfigured()) return;

  const db = getDb();
  const migrationsFolder = path.resolve(__dirname, 'migrations');
  await migrate(db, { migrationsFolder });

  // Always ensure P2 PostgreSQL tables (ptw_permits & audit_findings) & performance indexes exist
  await Promise.all([
    db.execute(sql`
      CREATE TABLE IF NOT EXISTS ptw_permits (
        ptw_no text PRIMARY KEY,
        issue_date text NOT NULL,
        shift text NOT NULL DEFAULT 'Day',
        site_id text NOT NULL DEFAULT 'MM-434',
        location_id text NOT NULL DEFAULT 'LOC-A-PD01',
        permit_type text NOT NULL,
        work_description text NOT NULL,
        performing_authority text NOT NULL,
        area_authority text NOT NULL,
        simops_conflict text NOT NULL DEFAULT 'No',
        isolation_loto text NOT NULL DEFAULT 'Not Required',
        status text NOT NULL DEFAULT 'Pending Sign-off',
        created_at timestamptz NOT NULL DEFAULT NOW(),
        updated_at timestamptz NOT NULL DEFAULT NOW()
      )
    `),
    db.execute(sql`
      CREATE TABLE IF NOT EXISTS audit_findings (
        audit_id text PRIMARY KEY,
        audit_date text NOT NULL,
        site_id text NOT NULL DEFAULT 'MM-434',
        area_zone text NOT NULL,
        audit_type text NOT NULL,
        checklist_ref text NOT NULL,
        finding_type text NOT NULL,
        finding_description text NOT NULL,
        risk_rating text NOT NULL DEFAULT 'Medium',
        auditor text NOT NULL,
        action_owner text NOT NULL,
        status text NOT NULL DEFAULT 'Open',
        created_at timestamptz NOT NULL DEFAULT NOW(),
        updated_at timestamptz NOT NULL DEFAULT NOW()
      )
    `),
  ]);

  // Ensure performance composite & partial indexes exist (idempotent)
  await Promise.all([
    db.execute(sql`CREATE INDEX IF NOT EXISTS idx_soc_cards_site_observed ON soc_cards (site_id, observed_at DESC)`),
    db.execute(sql`CREATE INDEX IF NOT EXISTS idx_action_items_status_due ON action_items (status, due_date)`),
    db.execute(sql`CREATE INDEX IF NOT EXISTS idx_soc_revisions_soc_id_seq ON soc_revisions (soc_id, id)`),
    db.execute(
      sql`CREATE INDEX IF NOT EXISTS idx_background_jobs_claim ON background_jobs (priority DESC, created_at ASC, next_run_at) WHERE status = 'queued'`
    ),
    db.execute(sql`CREATE INDEX IF NOT EXISTS idx_ptw_site_status ON ptw_permits (site_id, status)`),
    db.execute(sql`CREATE INDEX IF NOT EXISTS idx_ptw_issue_date ON ptw_permits (issue_date DESC)`),
    db.execute(sql`CREATE INDEX IF NOT EXISTS idx_audit_site_status ON audit_findings (site_id, status)`),
    db.execute(sql`CREATE INDEX IF NOT EXISTS idx_audit_date ON audit_findings (audit_date DESC)`),
  ]);

  if (!isDemoSeedingAllowed()) {
    console.log('Production mode detected (ALLOW_DEMO_SEED !== "true"): skipping automatic demo seeding.');
    return;
  }

  // Ensure pilot user accounts exist on a newly migrated dev/staging/demo DB
  await ensurePilotUsersSeeded();

  // Seed initial 200 PTW & 200 Audit rows into PostgreSQL only when tables are empty
  const [ptwCountRow, auditCountRow] = await Promise.all([
    db.select({ c: sql<number>`count(*)::int` }).from(ptwPermits),
    db.select({ c: sql<number>`count(*)::int` }).from(auditFindings),
  ]);
  if ((ptwCountRow[0]?.c ?? 0) === 0 || (auditCountRow[0]?.c ?? 0) === 0) {
    try {
      const snapPath = path.resolve(__dirname, '..', 'data', 'sheetsLiveSnapshot.json');
      const snap = JSON.parse(fs.readFileSync(snapPath, 'utf8')) as {
        ptw?: Array<Record<string, string>>;
        audit_list?: Array<Record<string, string>>;
      };
      if ((ptwCountRow[0]?.c ?? 0) === 0 && Array.isArray(snap.ptw) && snap.ptw.length > 0) {
        await db
          .insert(ptwPermits)
          .values(
            snap.ptw.map((r) => ({
              ptwNo: r.PTW_No,
              issueDate: r.Issue_Date || '2026-12-26',
              shift: r.Shift || 'Day',
              siteId: r.Site_ID || 'MM-434',
              locationId: r.Location_ID || 'LOC-A-PD01',
              permitType: r.Permit_Type || 'Cold Work',
              workDescription: r.Work_Description || '',
              performingAuthority: r.Performing_Authority || 'Deck Foreman',
              areaAuthority: r.Area_Authority || 'Chanchai Aksorndet HSE Team Lead',
              simopsConflict: r.SIMOPS_Conflict || 'No',
              isolationLoto: r.Isolation_LOTO || 'Not Required',
              status: r.Status || 'Active',
            }))
          )
          .onConflictDoNothing();
      }
      if ((auditCountRow[0]?.c ?? 0) === 0 && Array.isArray(snap.audit_list) && snap.audit_list.length > 0) {
        await db
          .insert(auditFindings)
          .values(
            snap.audit_list.map((r) => ({
              auditId: r.Audit_ID,
              auditDate: r.Audit_Date || '2026-12-26',
              siteId: r.Site_ID || 'MM-434',
              areaZone: r.Area_Zone || 'Pipe Deck',
              auditType: r.Audit_Type || 'Housekeeping & Walkdown',
              checklistRef: r.Checklist_Ref || 'CHK-01',
              findingType: r.Finding_Type || 'Observation',
              findingDescription: r.Finding_Description || '',
              riskRating: r.Risk_Rating || 'Medium',
              auditor: r.Auditor || 'Chanchai Aksorndet HSE Team Lead',
              actionOwner: r.Action_Owner || 'Deck Foreman (MM-434)',
              status: r.Status || 'Open',
            }))
          )
          .onConflictDoNothing();
      }
    } catch (err) {
      console.warn('PTW/Audit initial seed warning:', err);
    }
  }

  // Sync renamed primary rig ID & labels (RIG-ALPHA / Rig Alpha -> MM-434) idempotently on existing DBs
  const legacyRigCheck = await db.execute(
    sql`SELECT 1 FROM locations WHERE site_id = 'RIG-ALPHA' LIMIT 1`
  );
  if (legacyRigCheck.rows.length > 0) {
    await Promise.all([
      db.execute(sql`UPDATE users SET site_id = 'MM-434' WHERE site_id = 'RIG-ALPHA'`),
      db.execute(sql`UPDATE locations SET site_id = 'MM-434' WHERE site_id = 'RIG-ALPHA'`),
      db.execute(sql`UPDATE recipients SET site_id = 'MM-434', name = REPLACE(name, 'Rig Alpha', 'MM-434') WHERE site_id = 'RIG-ALPHA' OR name LIKE '%Rig Alpha%'`),
      db.execute(sql`UPDATE soc_cards SET site_id = 'MM-434' WHERE site_id = 'RIG-ALPHA'`),
      db.execute(sql`UPDATE action_items SET owner = REPLACE(owner, 'Rig Alpha', 'MM-434') WHERE owner LIKE '%Rig Alpha%'`),
      db.execute(sql`UPDATE report_packages SET site_id = 'MM-434' WHERE site_id = 'RIG-ALPHA'`),
      db.execute(sql`UPDATE soc_files SET site_id = 'MM-434' WHERE site_id = 'RIG-ALPHA'`),
      db.execute(sql`UPDATE background_jobs SET site_id = 'MM-434' WHERE site_id = 'RIG-ALPHA'`),
      db.execute(sql`UPDATE ptw_permits SET site_id = 'MM-434', area_authority = REPLACE(area_authority, 'Rig Alpha', 'MM-434') WHERE site_id = 'RIG-ALPHA' OR area_authority LIKE '%Rig Alpha%'`),
      db.execute(sql`UPDATE audit_findings SET site_id = 'MM-434', auditor = REPLACE(auditor, 'Rig Alpha', 'MM-434'), action_owner = REPLACE(action_owner, 'Rig Alpha', 'MM-434') WHERE site_id = 'RIG-ALPHA' OR auditor LIKE '%Rig Alpha%' OR action_owner LIKE '%Rig Alpha%'`),
    ]);
  }

  // Sync updated SSHE Officer display name only if legacy names still exist (avoids 4 table scans per restart)
  const legacyReviewerNames = ['นภาวรรณ ศรีสุข (SSHE Officer)', 'Chanchai Aksorndet'];
  const updatedReviewerName = 'Chanchai Aksorndet HSE Team Lead';
  const legacyCheck = await db
    .select({ id: users.id })
    .from(users)
    .where(inArray(users.name, legacyReviewerNames))
    .limit(1);
  if (legacyCheck.length > 0) {
    await Promise.all([
      db.update(users).set({ name: updatedReviewerName }).where(inArray(users.name, legacyReviewerNames)),
      db.update(socCards).set({ reviewerName: updatedReviewerName }).where(inArray(socCards.reviewerName, legacyReviewerNames)),
      db.update(socRevisions).set({ actor: updatedReviewerName }).where(inArray(socRevisions.actor, legacyReviewerNames)),
      db.update(actionItems).set({ verifiedBy: updatedReviewerName }).where(inArray(actionItems.verifiedBy, legacyReviewerNames)),
    ]);
  }

  // Seed pilot dataset automatically only on a fresh empty database,
  // or idempotently top-up SOC Cards & Actions to 200 mockup records when below 200.
  const [existingLocs, existingCardsCount] = await Promise.all([
    db.select({ count: sql<number>`count(*)::int` }).from(locations),
    db.select({ count: sql<number>`count(*)::int` }).from(socCards),
  ]);

  if ((existingLocs[0]?.count ?? 0) > 0 && (existingCardsCount[0]?.count ?? 0) >= 200) {
    return;
  }

  if ((existingLocs[0]?.count ?? 0) === 0) {
    await db
      .insert(locations)
      .values(
        INITIAL_LOCATIONS.map((l) => ({
          id: l.id,
          siteId: l.siteId,
          zoneGroup: l.zoneGroup,
          subAreaTh: l.subAreaTh,
          subAreaEn: l.subAreaEn,
          subAreaMs: l.subAreaMs,
          code: l.code,
        }))
      )
      .onConflictDoNothing();

    await db
      .insert(glossaryTerms)
      .values(
        INITIAL_GLOSSARY.map((g) => ({
          id: g.id,
          term: g.term,
          th: g.th,
          en: g.en,
          ms: g.ms,
          context: g.context,
          approvedBy: g.approvedBy,
        }))
      )
      .onConflictDoNothing();

    await db
      .insert(recipients)
      .values(
        INITIAL_RECIPIENTS.map((r) => ({
          id: r.id,
          name: r.name,
          role: r.role,
          email: r.email,
          siteId: r.site_id,
          cadences: r.cadences,
        }))
      )
      .onConflictDoNothing();
  }

  const initialCards = buildInitialCards();
  const insertedCards = await db
    .insert(socCards)
    .values(
      initialCards.map((c) => ({
        socId: c.soc_id,
        clientId: c.client_id,
        siteId: c.site_id,
        locationId: c.location_id,
        shift: c.shift,
        reportDate: c.report_date,
        observedAt: new Date(c.observed_at),
        submittedAt: c.submitted_at ? new Date(c.submitted_at) : null,
        authorId: c.author_id,
        authorName: c.author_name,
        language: c.language,
        inputMethod: c.input_method,
        status: c.status,
        fileId: c.file_id ?? null,
        fileCount: c.file_count,
        rawText: c.raw_text,
        confirmedText: c.confirmed_text,
        immediateAction: c.immediate_action,
        modelVersion: c.model_version ?? null,
        illegibleFlag: Boolean(c.illegible_flag),
        needsHumanTranscribe: Boolean(c.needs_human_transcribe),
        blurWarning: Boolean(c.blur_warning),
        translationDraft: c.translation_draft,
        immediateActionEn: c.immediate_action_en ?? null,
        approvedEn: c.approved_en,
        suggestedCategory: c.suggested_category ?? null,
        category: c.category ?? null,
        suggestedSeverity: c.suggested_severity ?? null,
        severity: c.severity ?? null,
        revision: c.revision,
        reviewerId: c.reviewer_id ?? null,
        reviewerName: c.reviewer_name ?? null,
        reviewedAt: c.reviewed_at ? new Date(c.reviewed_at) : null,
        returnReason: c.return_reason ?? null,
        returnField: c.return_field ?? null,
        negationAlert: c.negation_alert ?? [],
        aiTranslationAccurate: c.ai_translation_accurate ?? null,
        aiCategoryAccurate: c.ai_category_accurate ?? null,
        criticalErrorCaught: c.critical_error_caught ?? null,
        syncStatus: c.sync_status,
        syncedAt: c.synced_at ? new Date(c.synced_at) : null,
        syncAttempts: c.sync_attempts,
        syncError: c.sync_error ?? null,
      }))
    )
    .onConflictDoNothing()
    .returning({ socId: socCards.socId });

  if (insertedCards.length > 0) {
    const newlyInsertedIds = new Set(insertedCards.map((r) => r.socId));
    const revValues = initialCards
      .filter((c) => newlyInsertedIds.has(c.soc_id))
      .flatMap((c) =>
        c.history.map((h) => ({
          socId: c.soc_id,
          revision: h.revision,
          actor: h.actor,
          action: h.action,
          note: h.note ?? null,
          timestamp: new Date(h.timestamp),
        }))
      );
    if (revValues.length > 0) {
      await db.insert(socRevisions).values(revValues);
    }
  }

  await db
    .insert(actionItems)
    .values(
      INITIAL_ACTIONS.map((a) => ({
        actionId: a.action_id,
        socId: a.soc_id,
        description: a.description,
        owner: a.owner,
        dueDate: a.due_date,
        status: a.status,
        evidence: a.evidence ?? null,
        verifiedBy: a.verified_by ?? null,
        verifiedAt: a.verified_at ? new Date(a.verified_at) : null,
      }))
    )
    .onConflictDoNothing();

  if ((existingLocs[0]?.count ?? 0) === 0) {
    const initialReports = buildInitialReports();
    await db
      .insert(reportPackages)
      .values(
        initialReports.map((r) => ({
          reportId: r.report_id,
          cadence: r.cadence,
          siteId: r.site_id,
          periodLabel: r.period_label,
          reportVersion: r.report_version,
          includedSocIds: r.included_soc_ids,
          recipientList: r.recipient_list,
          summaryNote: r.summary_note,
          includePdfAttachment: r.include_pdf_attachment,
          status: r.status,
          approvalHash: r.approval_hash ?? null,
          approvedBy: r.approved_by ?? null,
          approvedAt: r.approved_at ? new Date(r.approved_at) : null,
          sentAt: r.sent_at ? new Date(r.sent_at) : null,
          providerId: r.provider_id ?? null,
          providerStatus: r.provider_status ?? null,
        }))
      )
      .onConflictDoNothing();

    await db
      .insert(systemEvents)
      .values(
        INITIAL_EVENTS.map((e) => ({
          eventId: e.event_id,
          actor: e.actor,
          eventTime: new Date(e.event_time),
          eventType: e.event_type,
          socId: e.soc_id ?? null,
          durationMs: e.duration_ms,
          costThb: String(e.cost_thb),
          errorCode: e.error_code ?? null,
        }))
      )
      .onConflictDoNothing();
  }

  console.log(`PostgreSQL migrations applied and ${initialCards.length}-card dataset synced (${insertedCards.length} newly added).`);
}
