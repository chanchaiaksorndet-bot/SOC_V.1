import test from 'node:test';
import assert from 'node:assert/strict';
import { computeBackoffMs, shouldDeadLetter } from './lib/jobs.ts';
import { computeKpiSummary } from './lib/kpi.ts';
import { enqueueJobSchema } from './routes/jobs.ts';

test('Exponential backoff doubles delay per attempt and caps at maxMs', () => {
  assert.equal(computeBackoffMs(1, 5_000, 60_000), 5_000);
  assert.equal(computeBackoffMs(2, 5_000, 60_000), 10_000);
  assert.equal(computeBackoffMs(3, 5_000, 60_000), 20_000);
  assert.equal(computeBackoffMs(10, 5_000, 60_000), 60_000);
});

test('Dead-letter transition activates strictly at maxAttempts boundary', () => {
  assert.equal(shouldDeadLetter(1, 3), false);
  assert.equal(shouldDeadLetter(2, 3), false);
  assert.equal(shouldDeadLetter(3, 3), true);
  assert.equal(shouldDeadLetter(4, 3), true);
});

test('Server KPI aggregator calculates CER, translation accuracy, P95 latency, cost, and 6 benchmark groups', () => {
  const summary = computeKpiSummary(
    [
      {
        language: 'th',
        inputMethod: 'photo',
        rawText: 'แรงดันสง',
        confirmedText: 'แรงดันสูง',
        aiTranslationAccurate: true,
        aiCategoryAccurate: true,
        criticalErrorCaught: false,
      },
      {
        language: 'th',
        inputMethod: 'handwriting',
        rawText: 'ยังไม่ได้ล็อกสลัก',
        confirmedText: 'ยังไม่ได้ล็อกสลัก',
        aiTranslationAccurate: false,
        aiCategoryAccurate: true,
        criticalErrorCaught: true,
      },
      {
        language: 'en',
        inputMethod: 'smart_form',
        rawText: 'Loose bolt',
        confirmedText: 'Loose bolt',
        aiTranslationAccurate: true,
        aiCategoryAccurate: false,
        criticalErrorCaught: false,
      },
    ],
    [
      { eventType: 'ocr_run', socId: 'SOC-1', durationMs: 2000, costThb: 0.25 },
      { eventType: 'translate_run', socId: 'SOC-1', durationMs: 1500, costThb: 0.15 },
      { eventType: 'ocr_run', socId: 'SOC-2', durationMs: 4200, costThb: 0.30 },
    ],
    { queued: 1, processing: 0, completed: 5, failed: 0, dead_letter: 0 }
  );

  // Only photo/handwriting counted for CER (smart_form excluded!)
  assert.equal(summary.cer.sample_cards, 2);
  assert.equal(summary.cer.total_edits, 1);
  assert.ok(summary.cer.overall_pct !== null && summary.cer.overall_pct > 0);

  // Translation: 2/3 = 66.7%, Category: 2/3 = 66.7%, Critical caught: 1
  assert.equal(summary.translation.passed, 2);
  assert.equal(summary.translation.total, 3);
  assert.equal(summary.category.passed, 2);
  assert.equal(summary.critical_errors_caught, 1);

  // Latency & cost
  assert.equal(summary.latency.ai_calls, 3);
  assert.equal(summary.latency.ai_p95_sec, 4.2);
  assert.equal(summary.cost.billed_cards, 2);
  assert.equal(summary.cost.avg_thb_per_card, 0.35);
  assert.equal(summary.cost.projected_monthly_4500_thb, 1575);

  // 6 groups (3 languages x 2 methods)
  assert.equal(summary.groups.length, 6);
  const thPhoto = summary.groups.find((g) => g.key === 'th-photo');
  assert.equal(thPhoto?.sample_size, 1);
  assert.equal(thPhoto?.cer_edits, 1);
});

test('enqueueJobSchema validates job types and bounds', () => {
  assert.equal(
    enqueueJobSchema.safeParse({
      job_type: 'sheets_sync',
      soc_id: 'SOC-2612-0001',
      priority: 2,
    }).success,
    true
  );
  assert.equal(
    enqueueJobSchema.safeParse({
      job_type: 'invalid_type',
    }).success,
    false
  );
});
