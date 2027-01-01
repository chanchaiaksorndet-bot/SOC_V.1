import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCER,
  computeCharacterEditDistance,
  computeOffshoreReportDate,
  computeReportApprovalHash,
  detectNegationTerms,
  hasNegationMismatch,
} from './cer.ts';
import {
  FIELD_QUICK_TEMPLATES,
  QUICK_IMMEDIATE_ACTIONS,
  speechLocaleForLanguage,
} from './fieldTemplates.ts';
import { evaluatePilotReadiness, normalizeDrCheckResponse } from './uatReadiness.ts';

test('computeCER returns 0% for identical Thai/EN/MS strings with whitespace normalization', () => {
  const r = computeCER('ยังไม่ได้เปลี่ยนสลิง  ที่ชำรุด', 'ยังไม่ได้เปลี่ยนสลิง ที่ชำรุด');
  assert.equal(r.edits, 0);
  assert.equal(r.cerPercent, 0);
});

test('computeCER calculates accurate edit distance for OCR character omission', () => {
  const ref = 'แรงดันสูง';
  const hyp = 'แรงดันสง';
  const edits = computeCharacterEditDistance(ref, hyp);
  const res = computeCER(ref, hyp);
  assert.equal(edits, 1);
  assert.equal(res.edits, 1);
  assert.equal(res.refLength, Array.from(ref).length);
  assert.ok(res.cerPercent > 0 && res.cerPercent < 20);
});

test('computeCER handles empty reference safely', () => {
  const res = computeCER('   ', 'abc');
  assert.equal(res.cerPercent, 0);
  assert.equal(res.refLength, 0);
});

test('T02 Negation Guard catches dropped Thai negation ("ยังไม่ได้" without "not yet")', () => {
  const source = 'ยังไม่ได้เปลี่ยนสลิงที่ชำรุด บริเวณ Pipe Deck';
  const badTranslation = 'The damaged lifting sling at Pipe Deck was replaced.';
  const goodTranslation = 'The damaged lifting sling at Pipe Deck has not yet been replaced.';

  assert.ok(detectNegationTerms(source).includes('ยังไม่ได้'));
  assert.equal(hasNegationMismatch(source, badTranslation), true);
  assert.equal(hasNegationMismatch(source, goodTranslation), false);
  // Empty / whitespace-only translation is pending translation, not a dropped negation
  assert.equal(hasNegationMismatch(source, ''), false);
  assert.equal(hasNegationMismatch(source, '   '), false);
});

test('T02 Negation Guard catches dropped Malay negation ("belum" / "tidak")', () => {
  const source = 'Tumpahan minyak hidraulik belum dibersihkan.';
  assert.equal(hasNegationMismatch(source, 'Hydraulic oil spill was cleaned.'), true);
  assert.equal(hasNegationMismatch(source, 'Hydraulic oil spill has not yet been cleaned.'), false);
});

test('computeOffshoreReportDate attributes Night shift 00:00-05:59 UTC+7 to previous operational day', () => {
  // 2026-12-26 02:30 Asia/Bangkok == 2026-12-25T19:30:00Z
  assert.equal(computeOffshoreReportDate('2026-12-25T19:30:00.000Z', 'Night'), '2026-12-25');
  // 2026-12-26 20:00 Asia/Bangkok == 2026-12-26T13:00:00Z
  assert.equal(computeOffshoreReportDate('2026-12-26T13:00:00.000Z', 'Night'), '2026-12-26');
  // Day shift 2026-12-26 09:00 Asia/Bangkok == 2026-12-26T02:00:00Z
  assert.equal(computeOffshoreReportDate('2026-12-26T02:00:00.000Z', 'Day'), '2026-12-26');
});

test('T04 Report Approval Hash is deterministic and invalidates on any recipient, attachment, or content change', () => {
  const base = {
    cadence: 'Daily',
    period_label: '26 Dec 2026',
    included_soc_ids: ['SOC-2612-0001', 'SOC-2612-0002'],
    recipient_list: ['oim@example.com', 'sshe@example.com'],
    summary_note: 'Daily handover summary',
    include_pdf_attachment: true,
  };

  const hash1 = computeReportApprovalHash(base);
  const hashSameOrderDiff = computeReportApprovalHash({
    ...base,
    included_soc_ids: ['SOC-2612-0002', 'SOC-2612-0001'],
    recipient_list: ['sshe@example.com', 'oim@example.com'],
  });
  const hashChangedRecipient = computeReportApprovalHash({
    ...base,
    recipient_list: [...base.recipient_list, 'extra@example.com'],
  });
  const hashChangedPdf = computeReportApprovalHash({
    ...base,
    include_pdf_attachment: false,
  });
  const hashChangedNote = computeReportApprovalHash({
    ...base,
    summary_note: 'Daily handover summary (edited)',
  });

  assert.equal(hash1, hashSameOrderDiff);
  assert.notEqual(hash1, hashChangedRecipient);
  assert.notEqual(hash1, hashChangedPdf);
  assert.notEqual(hash1, hashChangedNote);
});

test('Field quick templates cover TH/EN/MS and preserve negation safety across languages', () => {
  assert.ok(FIELD_QUICK_TEMPLATES.length >= 5);
  for (const tpl of FIELD_QUICK_TEMPLATES) {
    for (const lang of ['th', 'en', 'ms'] as const) {
      assert.ok(tpl.label[lang].trim().length > 0);
      assert.ok(tpl.observation[lang].trim().length > 0);
      assert.ok(tpl.immediateAction[lang].trim().length > 0);
    }
    if (tpl.tone === 'hazard') {
      assert.equal(hasNegationMismatch(tpl.observation.th, tpl.observation.en), false);
      assert.equal(hasNegationMismatch(tpl.observation.ms, tpl.observation.en), false);
    }
  }
  assert.ok(QUICK_IMMEDIATE_ACTIONS.th.length >= 3);
  assert.ok(QUICK_IMMEDIATE_ACTIONS.en.length >= 3);
  assert.ok(QUICK_IMMEDIATE_ACTIONS.ms.length >= 3);
  assert.equal(speechLocaleForLanguage('th'), 'th-TH');
  assert.equal(speechLocaleForLanguage('en'), 'en-US');
  assert.equal(speechLocaleForLanguage('ms'), 'ms-MY');
});

test('evaluatePilotReadiness accurately computes READY, CAUTION, and BLOCKED Go-Live verdicts', () => {
  const ready = evaluatePilotReadiness({
    overallCer: 3.2,
    ocrSampleCount: 150,
    transPct: 97.5,
    transTotal: 120,
    catPct: 92.0,
    catTotal: 120,
    aiP95Sec: 8.4,
    avgCostPerCard: 0.45,
    criticalCaughtCount: 4,
    dbConnected: true,
    redisConnected: true,
    aiConfigured: true,
    jwtSecretConfigured: true,
    drCheckPassed: true,
  });
  assert.equal(ready.verdict, 'READY');
  assert.equal(ready.passedCount, 6);
  assert.equal(ready.readinessPct, 100);

  const caution = evaluatePilotReadiness({
    overallCer: 6.5,
    ocrSampleCount: 20,
    transPct: 98,
    transTotal: 20,
    catPct: 91,
    catTotal: 20,
    aiP95Sec: 10,
    avgCostPerCard: 0.5,
    criticalCaughtCount: 1,
    dbConnected: true,
    redisConnected: false,
    aiConfigured: true,
    jwtSecretConfigured: false,
    drCheckPassed: null,
  });
  assert.equal(caution.verdict, 'CAUTION');

  const blocked = evaluatePilotReadiness({
    overallCer: 2.0,
    ocrSampleCount: 50,
    transPct: 98,
    transTotal: 50,
    catPct: 95,
    catTotal: 50,
    aiP95Sec: 6,
    avgCostPerCard: 0.3,
    criticalCaughtCount: 0,
    dbConnected: false,
    redisConnected: false,
    aiConfigured: false,
    jwtSecretConfigured: false,
    drCheckPassed: false,
  });
  assert.equal(blocked.verdict, 'BLOCKED');
});

test('normalizeDrCheckResponse maps backend T06DrReport shape safely into check items', () => {
  const res = normalizeDrCheckResponse({
    email_sending_safely_disabled: true,
    orphan_file_refs: 0,
    corrupted_report_hashes: 0,
    cards_count: 200,
    revisions_count: 350,
    actions_count: 40,
    reports_count: 3,
    passed_blueprint_t06: true,
    failures: [],
    checked_at: '2026-12-28T16:45:00.000Z',
  });
  assert.equal(res.passed, true);
  assert.equal(res.checks.length, 4);
  assert.equal(res.checks.every((c) => c.passed), true);
  assert.equal(res.checked_at, '2026-12-28T16:45:00.000Z');
});
