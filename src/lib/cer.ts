import type { LanguageCode, ShiftCode } from '../types/soc';

/**
 * Computes Levenshtein edit distance at character level (Unicode-safe for Thai/Latin/Malay).
 * Blueprint Page 7: CER = (Substitutions + Deletions + Insertions) / Ground-Truth Length
 */
export function computeCharacterEditDistance(reference: string, hypothesis: string): number {
  const ref = Array.from(reference.trim().replace(/\s+/g, ' '));
  const hyp = Array.from(hypothesis.trim().replace(/\s+/g, ' '));

  const m = ref.length;
  const n = hyp.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);

  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = ref[i - 1] === hyp[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j];
  }

  return prev[n];
}

export function computeCER(reference: string, hypothesis: string): {
  edits: number;
  refLength: number;
  cerPercent: number;
} {
  const refChars = Array.from(reference.trim().replace(/\s+/g, ' '));
  const refLength = refChars.length;
  if (refLength === 0) {
    return { edits: 0, refLength: 0, cerPercent: 0 };
  }
  const edits = computeCharacterEditDistance(reference, hypothesis);
  return {
    edits,
    refLength,
    cerPercent: Number(((edits / refLength) * 100).toFixed(2)),
  };
}

/**
 * Detects negation tokens across Thai, English, and Malay so SSHE reviewers
 * immediately notice life-critical negations (Blueprint Page 2 & T02).
 */
const NEGATION_PATTERNS: Record<LanguageCode | 'all', string[]> = {
  th: ['ยังไม่ได้', 'ยังไม่', 'ไม่ได้', 'ไม่มี', 'ไม่พบ', 'ไม่สวม', 'ไม่ปิด', 'ห้าม', 'ขาด', 'ชำรุด'],
  en: ['not yet', 'has not', 'have not', 'did not', 'no ', 'missing', 'without', 'never', 'unsecured', 'damaged'],
  ms: ['belum', 'tidak', 'tiada', 'jangan', 'tanpa', 'rosak'],
  all: [],
};

export function detectNegationTerms(text: string): string[] {
  const lower = text.toLowerCase();
  const found = new Set<string>();
  for (const lang of ['th', 'en', 'ms'] as const) {
    for (const token of NEGATION_PATTERNS[lang]) {
      if (lower.includes(token)) {
        found.add(token.trim());
      }
    }
  }
  return Array.from(found);
}

/**
 * Checks whether an English translation appears to have dropped a negation
 * that exists in the source text (Blueprint Page 2 example: "ยังไม่ได้" missing "not yet").
 */
export function hasNegationMismatch(sourceText: string, englishText: string): boolean {
  // Empty / untranslated text is "pending translation", not a dropped negation
  if (!englishText || !englishText.trim()) return false;
  const srcNegs = detectNegationTerms(sourceText);
  if (srcNegs.length === 0) return false;
  const enNegs = detectNegationTerms(englishText);
  // Check strict negation words specifically
  const strictSrc = srcNegs.some((t) =>
    ['ยังไม่ได้', 'ยังไม่', 'ไม่ได้', 'ไม่มี', 'ไม่สวม', 'ไม่ปิด', 'ห้าม', 'belum', 'tidak', 'tiada', 'not yet', 'has not', 'missing'].includes(t)
  );
  if (!strictSrc) return false;
  const hasEnNeg = enNegs.some((t) =>
    ['not yet', 'has not', 'have not', 'did not', 'no', 'missing', 'without', 'never', 'unsecured'].includes(t)
  ) || /\bnot\b/i.test(englishText);
  return !hasEnNeg;
}

/**
 * Offshore Operational Report Date calculation (Blueprint Page 5):
 * Day shift: 06:00–17:59 -> report_date = same calendar date
 * Night shift: 18:00–05:59 -> if time is 00:00–05:59, belongs to previous day's operational report_date.
 */
export function computeOffshoreReportDate(isoTimestamp: string, shift: ShiftCode): string {
  const dt = new Date(isoTimestamp);
  // Use UTC+7 (Asia/Bangkok offshore Gulf of Thailand standard)
  const localMs = dt.getTime() + 7 * 60 * 60 * 1000;
  const local = new Date(localMs);
  const hour = local.getUTCHours();

  if (shift === 'Night' && hour < 6) {
    local.setUTCDate(local.getUTCDate() - 1);
  }
  return local.toISOString().slice(0, 10);
}

/**
 * Deterministic fingerprint hash for Report Approval Gate (Blueprint Page 3 & T04).
 * Editing report content, attachments, or recipients changes the hash and forces re-approval.
 */
export function computeReportApprovalHash(params: {
  cadence: string;
  period_label: string;
  included_soc_ids: string[];
  recipient_list: string[];
  summary_note: string;
  include_pdf_attachment: boolean;
}): string {
  const payload = JSON.stringify({
    cadence: params.cadence,
    period_label: params.period_label,
    included_soc_ids: [...params.included_soc_ids].sort(),
    recipient_list: [...params.recipient_list].sort(),
    summary_note: params.summary_note.trim(),
    include_pdf_attachment: params.include_pdf_attachment,
  });
  let hash = 5381;
  for (let i = 0; i < payload.length; i++) {
    hash = ((hash << 5) + hash + payload.charCodeAt(i)) >>> 0;
  }
  return `SHA-${hash.toString(16).toUpperCase().padStart(8, '0')}`;
}

export function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function formatThaiDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('th-TH', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
