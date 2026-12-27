import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. Master Locations (Rig / รอบแท่น / Supply Vessel — unified ID across TH/EN/MS)
export const locations = pgTable(
  'locations',
  {
    id: text('id').primaryKey(),
    siteId: text('site_id').notNull(),
    zoneGroup: text('zone_group').notNull(), // 'Rig' | 'รอบแท่น' | 'Supply Vessel'
    subAreaTh: text('sub_area_th').notNull(),
    subAreaEn: text('sub_area_en').notNull(),
    subAreaMs: text('sub_area_ms').notNull(),
    code: text('code').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_locations_site').on(table.siteId)]
);

// 2. SSHE Approved Glossary (injected into AI OCR & Translation prompts)
export const glossaryTerms = pgTable('glossary_terms', {
  id: text('id').primaryKey(),
  term: text('term').notNull(),
  th: text('th').notNull(),
  en: text('en').notNull(),
  ms: text('ms').notNull(),
  context: text('context').notNull().default(''),
  approvedBy: text('approved_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 3. Report Recipients Directory
export const recipients = pgTable(
  'recipients',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    role: text('role').notNull(),
    email: text('email').notNull(),
    siteId: text('site_id').notNull(),
    cadences: jsonb('cadences').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_recipients_site').on(table.siteId)]
);

// 4. Primary SOC Cards Registry (Blueprint Page 5 — Single Source of Truth)
export const socCards = pgTable(
  'soc_cards',
  {
    socId: text('soc_id').primaryKey(),
    clientId: text('client_id').notNull(), // Idempotency key (T03)
    siteId: text('site_id').notNull(),
    locationId: text('location_id')
      .notNull()
      .references(() => locations.id),
    shift: text('shift').notNull(), // 'Day' | 'Night'
    reportDate: text('report_date').notNull(), // YYYY-MM-DD (offshore operational date)
    observedAt: timestamp('observed_at', { withTimezone: true }).notNull(),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    authorId: text('author_id').notNull(),
    authorName: text('author_name').notNull(),
    language: text('language').notNull(), // 'th' | 'en' | 'ms'
    inputMethod: text('input_method').notNull(), // 'photo' | 'pdf' | 'handwriting' | 'smart_form'
    status: text('status').notNull(), // '01_draft' .. '07_report_approved'

    // Content & File Reference (never store raw photo blobs inside primary table in prod)
    fileId: text('file_id'),
    fileCount: integer('file_count').notNull().default(0),
    rawText: text('raw_text').notNull().default(''),
    confirmedText: text('confirmed_text').notNull().default(''),
    immediateAction: text('immediate_action').notNull().default(''),
    modelVersion: text('model_version'),
    illegibleFlag: boolean('illegible_flag').notNull().default(false),
    needsHumanTranscribe: boolean('needs_human_transcribe').notNull().default(false),
    blurWarning: boolean('blur_warning').notNull().default(false),

    // Review & Optimistic Locking
    translationDraft: text('translation_draft').notNull().default(''),
    immediateActionEn: text('immediate_action_en'),
    approvedEn: text('approved_en').notNull().default(''),
    suggestedCategory: text('suggested_category'),
    category: text('category'),
    suggestedSeverity: text('suggested_severity'),
    severity: text('severity'),
    revision: integer('revision').notNull().default(1),
    reviewerId: text('reviewer_id'),
    reviewerName: text('reviewer_name'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    returnReason: text('return_reason'),
    returnField: text('return_field'),
    negationAlert: jsonb('negation_alert').$type<string[]>().notNull().default([]),

    // Ground-truth AI KPI tracking (Blueprint Page 7)
    aiTranslationAccurate: boolean('ai_translation_accurate'),
    aiCategoryAccurate: boolean('ai_category_accurate'),
    criticalErrorCaught: boolean('critical_error_caught'),

    // External Google Sheets Sync state
    syncStatus: text('sync_status').notNull().default('not_queued'), // 'not_queued' | 'queued' | 'synced' | 'failed'
    syncedAt: timestamp('synced_at', { withTimezone: true }),
    syncAttempts: integer('sync_attempts').notNull().default(0),
    syncError: text('sync_error'),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_soc_cards_client_id').on(table.clientId),
    index('idx_soc_cards_site_status').on(table.siteId, table.status),
    index('idx_soc_cards_report_date').on(table.reportDate),
    index('idx_soc_cards_author').on(table.authorId),
  ]
);

// 5. Card Revision & Audit Trail
export const socRevisions = pgTable(
  'soc_revisions',
  {
    id: serial('id').primaryKey(),
    socId: text('soc_id')
      .notNull()
      .references(() => socCards.socId, { onDelete: 'cascade' }),
    revision: integer('revision').notNull(),
    actor: text('actor').notNull(),
    action: text('action').notNull(),
    note: text('note'),
    timestamp: timestamp('timestamp', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_soc_revisions_soc_id').on(table.socId)]
);

// 6. Follow-up Corrective Actions (separate lifecycle from Card Approval)
export const actionItems = pgTable(
  'action_items',
  {
    actionId: text('action_id').primaryKey(),
    socId: text('soc_id')
      .notNull()
      .references(() => socCards.socId, { onDelete: 'cascade' }),
    description: text('description').notNull(),
    owner: text('owner').notNull(),
    dueDate: text('due_date').notNull(), // YYYY-MM-DD
    status: text('status').notNull().default('Open'), // 'Open' | 'In Progress' | 'Pending Verify' | 'Closed'
    evidence: text('evidence'),
    verifiedBy: text('verified_by'),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_action_items_soc_id').on(table.socId)]
);

// 7. Report Packages & Approval Gate (Blueprint Page 3 & T04)
export const reportPackages = pgTable(
  'report_packages',
  {
    reportId: text('report_id').primaryKey(),
    cadence: text('cadence').notNull(), // 'Daily' | 'Weekly' | 'Monthly'
    siteId: text('site_id').notNull(),
    periodLabel: text('period_label').notNull(),
    reportVersion: integer('report_version').notNull().default(1),
    includedSocIds: jsonb('included_soc_ids').$type<string[]>().notNull().default([]),
    recipientList: jsonb('recipient_list').$type<string[]>().notNull().default([]),
    summaryNote: text('summary_note').notNull().default(''),
    includePdfAttachment: boolean('include_pdf_attachment').notNull().default(true),
    status: text('status').notNull().default('Draft'), // 'Draft' | 'Approved' | 'Sent' | 'Cancelled'
    approvalHash: text('approval_hash'),
    approvedBy: text('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    providerId: text('provider_id'),
    providerStatus: text('provider_status'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_reports_site_status').on(table.siteId, table.status)]
);

// 8. Non-PII System Events & KPI Telemetry (Blueprint Page 5 & 7)
export const systemEvents = pgTable(
  'system_events',
  {
    eventId: text('event_id').primaryKey(),
    actor: text('actor').notNull(),
    eventTime: timestamp('event_time', { withTimezone: true }).defaultNow().notNull(),
    eventType: text('event_type').notNull(),
    socId: text('soc_id'),
    durationMs: integer('duration_ms').notNull().default(0),
    costThb: numeric('cost_thb', { precision: 10, scale: 3 }).notNull().default('0'),
    errorCode: text('error_code'),
  },
  (table) => [index('idx_system_events_time').on(table.eventTime)]
);

// 9. Individual User Accounts & Auth (Backend Phase 2)
export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    role: text('role').notNull(), // 'crew' | 'sshe_reviewer' | 'sshe_admin' | 'executive' | 'it_settings'
    siteId: text('site_id').notNull(), // 'RIG-ALPHA' | 'RIG-BRAVO' | 'ALL'
    shift: text('shift').notNull().default('Day'), // 'Day' | 'Night'
    passwordHash: text('password_hash').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('uq_users_email').on(table.email)]
);

// 10. Private Object Storage Registry (Backend Phase 2 — Blueprint Page 4 & 5)
export const socFiles = pgTable(
  'soc_files',
  {
    fileId: text('file_id').primaryKey(),
    socId: text('soc_id').references(() => socCards.socId, { onDelete: 'set null' }),
    siteId: text('site_id').notNull(),
    uploaderId: text('uploader_id').notNull(),
    mimeType: text('mime_type').notNull(),
    byteSize: integer('byte_size').notNull(),
    sha256: text('sha256').notNull(),
    storageBackend: text('storage_backend').notNull(), // 's3' | 'local_private'
    storageKey: text('storage_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_soc_files_site').on(table.siteId),
    index('idx_soc_files_soc_id').on(table.socId),
  ]
);

// 11. PostgreSQL-backed Async Job Queue (Backend Phase 3 — FOR UPDATE SKIP LOCKED)
export const backgroundJobs = pgTable(
  'background_jobs',
  {
    jobId: text('job_id').primaryKey(),
    dedupeKey: text('dedupe_key'),
    jobType: text('job_type').notNull(), // 'ocr_card' | 'translate_card' | 'sheets_sync' | 'report_dispatch'
    socId: text('soc_id'),
    siteId: text('site_id').notNull().default('RIG-ALPHA'),
    status: text('status').notNull().default('queued'), // 'queued' | 'processing' | 'completed' | 'failed' | 'dead_letter'
    priority: integer('priority').notNull().default(0),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    result: jsonb('result').$type<Record<string, unknown>>(),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    nextRunAt: timestamp('next_run_at', { withTimezone: true }).defaultNow().notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    durationMs: integer('duration_ms'),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_bg_jobs_status_next_run').on(table.status, table.nextRunAt),
    index('idx_bg_jobs_soc_id').on(table.socId),
    uniqueIndex('uq_bg_jobs_dedupe_key').on(table.dedupeKey),
  ]
);

// 12. Offshore Permit to Work (PTW) Register (P2 — PostgreSQL-backed)
export const ptwPermits = pgTable(
  'ptw_permits',
  {
    ptwNo: text('ptw_no').primaryKey(),
    issueDate: text('issue_date').notNull(), // YYYY-MM-DD
    shift: text('shift').notNull().default('Day'),
    siteId: text('site_id').notNull().default('RIG-ALPHA'),
    locationId: text('location_id').notNull().default('LOC-A-PD01'),
    permitType: text('permit_type').notNull(),
    workDescription: text('work_description').notNull(),
    performingAuthority: text('performing_authority').notNull(),
    areaAuthority: text('area_authority').notNull(),
    simopsConflict: text('simops_conflict').notNull().default('No'),
    isolationLoto: text('isolation_loto').notNull().default('Not Required'),
    status: text('status').notNull().default('Pending Sign-off'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_ptw_site_status').on(table.siteId, table.status),
    index('idx_ptw_issue_date').on(table.issueDate),
  ]
);

// 13. Offshore SSHE Audit & Inspection Findings (P2 — PostgreSQL-backed)
export const auditFindings = pgTable(
  'audit_findings',
  {
    auditId: text('audit_id').primaryKey(),
    auditDate: text('audit_date').notNull(), // YYYY-MM-DD
    siteId: text('site_id').notNull().default('RIG-ALPHA'),
    areaZone: text('area_zone').notNull(),
    auditType: text('audit_type').notNull(),
    checklistRef: text('checklist_ref').notNull(),
    findingType: text('finding_type').notNull(),
    findingDescription: text('finding_description').notNull(),
    riskRating: text('risk_rating').notNull().default('Medium'),
    auditor: text('auditor').notNull(),
    actionOwner: text('action_owner').notNull(),
    status: text('status').notNull().default('Open'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_audit_site_status').on(table.siteId, table.status),
    index('idx_audit_date').on(table.auditDate),
  ]
);

export type DbLocation = typeof locations.$inferSelect;
export type DbGlossaryTerm = typeof glossaryTerms.$inferSelect;
export type DbRecipient = typeof recipients.$inferSelect;
export type DbSocCard = typeof socCards.$inferSelect;
export type DbSocRevision = typeof socRevisions.$inferSelect;
export type DbActionItem = typeof actionItems.$inferSelect;
export type DbReportPackage = typeof reportPackages.$inferSelect;
export type DbSystemEvent = typeof systemEvents.$inferSelect;
export type DbUser = typeof users.$inferSelect;
export type DbSocFile = typeof socFiles.$inferSelect;
export type DbBackgroundJob = typeof backgroundJobs.$inferSelect;
export type DbPtwPermit = typeof ptwPermits.$inferSelect;
export type DbAuditFinding = typeof auditFindings.$inferSelect;
