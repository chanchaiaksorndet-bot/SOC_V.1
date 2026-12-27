import { computeCER } from '../../src/lib/cer.ts';
import type { QueueStats } from './jobs.ts';

export interface KpiCardInput {
  language: string;
  inputMethod: string;
  rawText: string;
  confirmedText: string;
  aiTranslationAccurate: boolean | null;
  aiCategoryAccurate: boolean | null;
  criticalErrorCaught: boolean | null;
}

export interface KpiEventInput {
  eventType: string;
  socId: string | null;
  durationMs: number;
  costThb: number;
}

export interface KpiGroupBenchmark {
  key: string;
  language: 'th' | 'en' | 'ms';
  method: 'photo' | 'handwriting';
  sample_size: number;
  target_sample_size: number;
  cer_pct: number | null;
  cer_edits: number;
  cer_ref_chars: number;
  translation_ok: number;
  translation_total: number;
  translation_pct: number | null;
}

export interface KpiSummary {
  cer: {
    overall_pct: number | null;
    total_edits: number;
    total_ref_chars: number;
    sample_cards: number;
    target_pct: number;
  };
  translation: {
    accuracy_pct: number | null;
    passed: number;
    total: number;
    target_pct: number;
  };
  category: {
    accuracy_pct: number | null;
    passed: number;
    total: number;
    target_pct: number;
  };
  critical_errors_caught: number;
  latency: {
    ai_p95_sec: number | null;
    ai_calls: number;
    target_ai_p95_sec: number;
  };
  cost: {
    avg_thb_per_card: number | null;
    projected_monthly_4500_thb: number | null;
    target_thb_per_card: number;
    target_monthly_cap_thb: number;
    billed_cards: number;
  };
  queue: QueueStats;
  groups: KpiGroupBenchmark[];
}

/**
 * Computes Blueprint Page 7 & 8 AI & System Performance KPIs on the server.
 */
export function computeKpiSummary(
  cards: KpiCardInput[],
  events: KpiEventInput[],
  queue: QueueStats
): KpiSummary {
  const ocrCards = cards.filter(
    (c) => c.inputMethod !== 'smart_form' && c.rawText.trim().length > 0 && c.confirmedText.trim().length > 0
  );

  let totalEdits = 0;
  let totalRefChars = 0;
  for (const c of ocrCards) {
    const r = computeCER(c.confirmedText, c.rawText);
    totalEdits += r.edits;
    totalRefChars += r.refLength;
  }

  const evalTrans = cards.filter((c) => typeof c.aiTranslationAccurate === 'boolean');
  const transOk = evalTrans.filter((c) => c.aiTranslationAccurate === true).length;

  const evalCat = cards.filter((c) => typeof c.aiCategoryAccurate === 'boolean');
  const catOk = evalCat.filter((c) => c.aiCategoryAccurate === true).length;

  const criticalCaught = cards.filter((c) => c.criticalErrorCaught === true).length;

  const aiEvents = events.filter((e) => e.eventType === 'ocr_run' || e.eventType === 'translate_run');
  const sortedMs = aiEvents.map((e) => e.durationMs).sort((a, b) => a - b);
  const aiP95Sec =
    sortedMs.length > 0
      ? Number((sortedMs[Math.min(sortedMs.length - 1, Math.floor(sortedMs.length * 0.95))] / 1000).toFixed(2))
      : null;

  const totalCost = events.reduce((acc, e) => acc + e.costThb, 0);
  const billedCardIds = new Set(events.filter((e) => e.socId && e.costThb > 0).map((e) => e.socId!));
  const avgCostPerCard = billedCardIds.size > 0 ? Number((totalCost / billedCardIds.size).toFixed(2)) : null;

  const groups: KpiGroupBenchmark[] = [];
  for (const lang of ['th', 'en', 'ms'] as const) {
    for (const method of ['photo', 'handwriting'] as const) {
      const subset = cards.filter((c) => c.language === lang && c.inputMethod === method);
      let gEdits = 0;
      let gChars = 0;
      for (const c of subset) {
        if (c.rawText && c.confirmedText) {
          const r = computeCER(c.confirmedText, c.rawText);
          gEdits += r.edits;
          gChars += r.refLength;
        }
      }
      const gTrans = subset.filter((c) => typeof c.aiTranslationAccurate === 'boolean');
      const gTransOk = gTrans.filter((c) => c.aiTranslationAccurate === true).length;
      groups.push({
        key: `${lang}-${method}`,
        language: lang,
        method,
        sample_size: subset.length,
        target_sample_size: 50,
        cer_pct: gChars > 0 ? Number(((gEdits / gChars) * 100).toFixed(2)) : null,
        cer_edits: gEdits,
        cer_ref_chars: gChars,
        translation_ok: gTransOk,
        translation_total: gTrans.length,
        translation_pct: gTrans.length > 0 ? Number(((gTransOk / gTrans.length) * 100).toFixed(1)) : null,
      });
    }
  }

  return {
    cer: {
      overall_pct: totalRefChars > 0 ? Number(((totalEdits / totalRefChars) * 100).toFixed(2)) : null,
      total_edits: totalEdits,
      total_ref_chars: totalRefChars,
      sample_cards: ocrCards.length,
      target_pct: 5,
    },
    translation: {
      accuracy_pct: evalTrans.length > 0 ? Number(((transOk / evalTrans.length) * 100).toFixed(1)) : null,
      passed: transOk,
      total: evalTrans.length,
      target_pct: 96,
    },
    category: {
      accuracy_pct: evalCat.length > 0 ? Number(((catOk / evalCat.length) * 100).toFixed(1)) : null,
      passed: catOk,
      total: evalCat.length,
      target_pct: 90,
    },
    critical_errors_caught: criticalCaught,
    latency: {
      ai_p95_sec: aiP95Sec,
      ai_calls: aiEvents.length,
      target_ai_p95_sec: 15,
    },
    cost: {
      avg_thb_per_card: avgCostPerCard,
      projected_monthly_4500_thb: avgCostPerCard !== null ? Math.round(avgCostPerCard * 4500) : null,
      target_thb_per_card: 1.0,
      target_monthly_cap_thb: 4500,
      billed_cards: billedCardIds.size,
    },
    queue,
    groups,
  };
}
