import crypto from 'crypto';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type * as schema from '../db/schema.ts';
import {
  systemEvents,
  type DbActionItem,
  type DbReportPackage,
  type DbSocCard,
  type DbSocRevision,
  type DbSystemEvent,
} from '../db/schema.ts';
import type { ActorContext } from '../middleware/actor.ts';

/**
 * Cryptographic SHA-256 Approval Hash for Report Approval Gate (Blueprint Page 3 & T04).
 */
export function computeServerReportHash(params: {
  cadence: string;
  period_label: string;
  included_soc_ids: string[];
  recipient_list: string[];
  summary_note: string;
  include_pdf_attachment: boolean;
}): string {
  const canonical = JSON.stringify({
    cadence: params.cadence,
    period_label: params.period_label,
    included_soc_ids: [...params.included_soc_ids].sort(),
    recipient_list: [...params.recipient_list].sort(),
    summary_note: params.summary_note.trim(),
    include_pdf_attachment: Boolean(params.include_pdf_attachment),
  });
  const digest = crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 16).toUpperCase();
  return `SHA256-${digest}`;
}

export function mapCardToDto(
  row: DbSocCard,
  history: DbSocRevision[],
  actor: ActorContext
) {
  // Blueprint Page 3: Executive dashboard hides reporter identity & raw file reference by default
  const hidePii = actor.role === 'executive';

  return {
    soc_id: row.socId,
    client_id: row.clientId,
    site_id: row.siteId,
    location_id: row.locationId,
    shift: row.shift,
    report_date: row.reportDate,
    observed_at: row.observedAt.toISOString(),
    submitted_at: row.submittedAt?.toISOString(),
    author_id: hidePii ? '[REDACTED]' : row.authorId,
    author_name: hidePii ? '[ซ่อนตามนโยบายผู้บริหาร]' : row.authorName,
    language: row.language,
    input_method: row.inputMethod,
    status: row.status,
    file_id: hidePii ? undefined : row.fileId ?? undefined,
    file_count: row.fileCount,
    raw_text: row.rawText,
    confirmed_text: row.confirmedText,
    immediate_action: row.immediateAction,
    model_version: row.modelVersion ?? undefined,
    illegible_flag: row.illegibleFlag,
    needs_human_transcribe: row.needsHumanTranscribe,
    blur_warning: row.blurWarning,
    translation_draft: row.translationDraft,
    immediate_action_en: row.immediateActionEn ?? undefined,
    approved_en: row.approvedEn,
    suggested_category: row.suggestedCategory ?? undefined,
    category: row.category ?? undefined,
    suggested_severity: row.suggestedSeverity ?? undefined,
    severity: row.severity ?? undefined,
    revision: row.revision,
    reviewer_id: row.reviewerId ?? undefined,
    reviewer_name: row.reviewerName ?? undefined,
    reviewed_at: row.reviewedAt?.toISOString(),
    return_reason: row.returnReason ?? undefined,
    return_field: row.returnField ?? undefined,
    negation_alert: row.negationAlert ?? [],
    ai_translation_accurate: row.aiTranslationAccurate ?? undefined,
    ai_category_accurate: row.aiCategoryAccurate ?? undefined,
    critical_error_caught: row.criticalErrorCaught ?? undefined,
    sync_status: row.syncStatus,
    synced_at: row.syncedAt?.toISOString(),
    sync_attempts: row.syncAttempts,
    sync_error: row.syncError ?? undefined,
    history: history.map((h) => ({
      revision: h.revision,
      actor: hidePii && h.action === 'created' ? '[ซ่อนตามนโยบายผู้บริหาร]' : h.actor,
      action: h.action,
      timestamp: h.timestamp.toISOString(),
      note: h.note ?? undefined,
    })),
  };
}

export function mapActionToDto(row: DbActionItem) {
  return {
    action_id: row.actionId,
    soc_id: row.socId,
    description: row.description,
    owner: row.owner,
    due_date: row.dueDate,
    status: row.status,
    evidence: row.evidence ?? undefined,
    verified_by: row.verifiedBy ?? undefined,
    verified_at: row.verifiedAt?.toISOString(),
  };
}

export function mapReportToDto(row: DbReportPackage) {
  return {
    report_id: row.reportId,
    cadence: row.cadence,
    site_id: row.siteId,
    period_label: row.periodLabel,
    report_version: row.reportVersion,
    included_soc_ids: row.includedSocIds ?? [],
    recipient_list: row.recipientList ?? [],
    summary_note: row.summaryNote,
    include_pdf_attachment: row.includePdfAttachment,
    status: row.status,
    approval_hash: row.approvalHash ?? undefined,
    approved_by: row.approvedBy ?? undefined,
    approved_at: row.approvedAt?.toISOString(),
    sent_at: row.sentAt?.toISOString(),
    provider_id: row.providerId ?? undefined,
    provider_status: row.providerStatus ?? undefined,
  };
}

export function mapEventToDto(row: DbSystemEvent) {
  return {
    event_id: row.eventId,
    actor: row.actor,
    event_time: row.eventTime.toISOString(),
    event_type: row.eventType,
    soc_id: row.socId ?? undefined,
    duration_ms: row.durationMs,
    cost_thb: Number(row.costThb),
    error_code: row.errorCode ?? undefined,
  };
}

export async function recordSystemEvent(
  db: NodePgDatabase<typeof schema>,
  params: {
    actor: string;
    event_type: string;
    soc_id?: string;
    duration_ms?: number;
    cost_thb?: number;
    error_code?: string;
  }
): Promise<void> {
  const eventId = `EV-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  await db.insert(systemEvents).values({
    eventId,
    actor: params.actor,
    eventType: params.event_type,
    socId: params.soc_id ?? null,
    durationMs: Math.max(0, Math.round(params.duration_ms ?? 0)),
    costThb: String((params.cost_thb ?? 0).toFixed(3)),
    errorCode: params.error_code ?? null,
  });
}
