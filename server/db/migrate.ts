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
  glossaryTerms,
  locations,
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

/**
 * Runs Drizzle SQL migrations on server startup when DATABASE_URL is configured,
 * and idempotently seeds the 32-card pilot dataset only if the database is empty.
 */
export async function ensureDatabaseReady(): Promise<void> {
  if (!isDatabaseConfigured()) return;

  const db = getDb();
  const migrationsFolder = path.resolve(__dirname, 'migrations');
  await migrate(db, { migrationsFolder });

  // Always ensure pilot user accounts exist on a newly migrated DB
  await ensurePilotUsersSeeded();

  // Ensure performance composite & partial indexes exist (idempotent)
  await Promise.all([
    db.execute(sql`CREATE INDEX IF NOT EXISTS idx_soc_cards_site_observed ON soc_cards (site_id, observed_at DESC)`),
    db.execute(sql`CREATE INDEX IF NOT EXISTS idx_action_items_status_due ON action_items (status, due_date)`),
    db.execute(sql`CREATE INDEX IF NOT EXISTS idx_soc_revisions_soc_id_seq ON soc_revisions (soc_id, id)`),
    db.execute(
      sql`CREATE INDEX IF NOT EXISTS idx_background_jobs_claim ON background_jobs (priority DESC, created_at ASC, next_run_at) WHERE status = 'queued'`
    ),
  ]);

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

  // Seed pilot dataset automatically only on a fresh empty database
  const existingLocs = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(locations);

  if ((existingLocs[0]?.count ?? 0) > 0) {
    return;
  }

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

  const initialCards = buildInitialCards();
  for (const c of initialCards) {
    const inserted = await db
      .insert(socCards)
      .values({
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
      })
      .onConflictDoNothing()
      .returning({ socId: socCards.socId });

    if (inserted.length > 0 && c.history.length > 0) {
      await db.insert(socRevisions).values(
        c.history.map((h) => ({
          socId: c.soc_id,
          revision: h.revision,
          actor: h.actor,
          action: h.action,
          note: h.note ?? null,
          timestamp: new Date(h.timestamp),
        }))
      );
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

  console.log('PostgreSQL migrations applied and initial 32-card pilot dataset seeded.');
}
