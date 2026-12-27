export function computePercentile(samples: number[], percentile: number): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((percentile / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

export interface T05LoadReport {
  total_requests: number;
  succeeded: number;
  failed: number;
  success_rate_pct: number;
  idempotency_duplicates: number;
  p50_ms: number;
  p95_ms: number;
  max_ms: number;
  passed_blueprint_t05: boolean;
  failures: string[];
}

/**
 * Evaluates Blueprint Page 7 & 8 (T05) acceptance criteria:
 * - Success rate >= 98%
 * - API P95 latency <= 2,000 ms
 * - Zero duplicate cards on idempotent resend
 */
export function evaluateT05Metrics(params: {
  latenciesMs: number[];
  succeeded: number;
  failed: number;
  idempotencyDuplicates: number;
}): T05LoadReport {
  const total = params.succeeded + params.failed;
  const successRatePct = total > 0 ? Number(((params.succeeded / total) * 100).toFixed(2)) : 0;
  const p50 = computePercentile(params.latenciesMs, 50);
  const p95 = computePercentile(params.latenciesMs, 95);
  const max = params.latenciesMs.length > 0 ? Math.max(...params.latenciesMs) : 0;

  const failures: string[] = [];
  if (successRatePct < 98) failures.push(`Success rate ${successRatePct}% < 98% target`);
  if (p95 > 2000) failures.push(`API P95 latency ${p95}ms > 2000ms target`);
  if (params.idempotencyDuplicates > 0) failures.push(`Detected ${params.idempotencyDuplicates} duplicate cards`);

  return {
    total_requests: total,
    succeeded: params.succeeded,
    failed: params.failed,
    success_rate_pct: successRatePct,
    idempotency_duplicates: params.idempotencyDuplicates,
    p50_ms: p50,
    p95_ms: p95,
    max_ms: Number(max.toFixed(2)),
    passed_blueprint_t05: failures.length === 0,
    failures,
  };
}

export interface T06DrReport {
  email_sending_safely_disabled: boolean;
  orphan_file_refs: number;
  corrupted_report_hashes: number;
  cards_count: number;
  revisions_count: number;
  actions_count: number;
  reports_count: number;
  passed_blueprint_t06: boolean;
  failures: string[];
}

/**
 * Evaluates Blueprint Page 8 (T06) Disaster Recovery restore criteria:
 * - EMAIL_SENDING_ENABLED must be disabled in staging restore (no duplicate emails)
 * - Zero broken file references for uploaded soc_files
 * - Zero approval hash mismatches on Approved reports
 */
export function evaluateT06DrChecks(params: {
  emailSendingEnabled: boolean;
  orphanFileRefs: number;
  corruptedReportHashes: number;
  cardsCount: number;
  revisionsCount: number;
  actionsCount: number;
  reportsCount: number;
}): T06DrReport {
  const failures: string[] = [];
  if (params.emailSendingEnabled) {
    failures.push('EMAIL_SENDING_ENABLED=true in DR/staging environment (risk of duplicate email dispatch!)');
  }
  if (params.orphanFileRefs > 0) {
    failures.push(`Found ${params.orphanFileRefs} SOC cards referencing missing soc_files rows`);
  }
  if (params.corruptedReportHashes > 0) {
    failures.push(`Found ${params.corruptedReportHashes} Approved reports with invalid SHA-256 approval_hash`);
  }
  if (params.cardsCount === 0) {
    failures.push('Restored database has 0 soc_cards rows');
  }

  return {
    email_sending_safely_disabled: !params.emailSendingEnabled,
    orphan_file_refs: params.orphanFileRefs,
    corrupted_report_hashes: params.corruptedReportHashes,
    cards_count: params.cardsCount,
    revisions_count: params.revisionsCount,
    actions_count: params.actionsCount,
    reports_count: params.reportsCount,
    passed_blueprint_t06: failures.length === 0,
    failures,
  };
}
