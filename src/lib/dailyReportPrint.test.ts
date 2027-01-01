import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_REPORT_EMAIL_CONFIG,
  buildExecutiveDailyReportHtml,
  computeDefaultPeriodLabel,
  parseRecipientEmails,
} from './dailyReportPrint.ts';

test('parseRecipientEmails separates valid, duplicate, and invalid addresses', () => {
  const res = parseRecipientEmails('a@rig.com, invalid-email; B@rig.com\na@rig.com, bad@');
  assert.deepEqual(res.valid, ['a@rig.com', 'B@rig.com']);
  assert.deepEqual(res.invalid, ['invalid-email', 'bad@']);
});

test('computeDefaultPeriodLabel applies offshore night-shift operational day boundary', () => {
  // 2027-01-02 02:00 UTC+7 (2027-01-01T19:00:00Z) should map to operational day 2027-01-01
  const label = computeDefaultPeriodLabel({
    site: 'MM-434',
    shift: 'Night',
    dateFrom: '',
    dateTo: '',
    selectedDate: null,
    now: new Date('2027-01-01T19:00:00Z'),
  });
  assert.equal(label, '2027-01-01 (MM-434 · Night Shift)');

  const ranged = computeDefaultPeriodLabel({
    site: 'ALL',
    shift: 'ALL',
    dateFrom: '2026-12-25',
    dateTo: '2027-01-01',
    selectedDate: null,
  });
  assert.equal(ranged, '2026-12-25 to 2027-01-01 (ALL · All Shifts)');
});

test('buildExecutiveDailyReportHtml escapes XSS payloads and renders counts & hash', () => {
  const html = buildExecutiveDailyReportHtml({
    reportId: 'RPT-2701-D01',
    periodLabel: '2027-01-01 (MM-434 · Day Shift)',
    generatedBy: '<script>alert(1)</script>SSHE',
    summaryNote: 'Summary with <img src=x onerror=alert(2)>',
    approvalHash: 'abc123sha256',
    statusLabel: 'Approved & Staged (T06 Safe Guard)',
    recipientList: ['sshe@rig.com'],
    lang: 'th',
    filters: {
      site: 'MM-434',
      shift: 'Day',
      dateFrom: '2027-01-01',
      dateTo: '2027-01-01',
      selectedDate: null,
      severity: 'High',
      highRiskOnly: false,
      activeChipLabels: [],
    },
    socRows: [
      {
        soc_id: 'SOC-2701-001',
        report_date: '2027-01-01',
        shift: 'Day',
        site_id: 'MM-434',
        location_id: 'LOC-A-PD01',
        category: 'Lifting & Rigging',
        severity: 'High',
        summary: 'Damaged sling <svg onload=alert(3)>',
      },
    ],
    ptwRows: [],
    socPendingRows: [],
    auditRows: [],
  });

  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(!html.includes('<img src=x onerror=alert(2)>'));
  assert.ok(!html.includes('<svg onload=alert(3)>'));
  assert.ok(html.includes('RPT-2701-D01'));
  assert.ok(html.includes('abc123sha256'));
  assert.ok(html.includes('Damaged sling &lt;svg onload=alert(3)&gt;'));
  assert.ok(html.includes('2026 © CHANCHAI AKSORNDET. All Rights Reserved.'));
});

test('DEFAULT_REPORT_EMAIL_CONFIG and print HTML render Sender/Reply-To, To, and CC safely', () => {
  assert.equal(DEFAULT_REPORT_EMAIL_CONFIG.senderReplyTo, 'a_chanchai@hotmail.com');
  assert.deepEqual(DEFAULT_REPORT_EMAIL_CONFIG.to, ['chanchaiaksorndet@gmail.com']);
  assert.deepEqual(DEFAULT_REPORT_EMAIL_CONFIG.cc, ['a_chanchai@hotmail.com']);

  const html = buildExecutiveDailyReportHtml({
    periodLabel: '2027-01-01 (MM-434 · All Shifts)',
    generatedBy: 'Admin',
    senderReplyTo: 'a_chanchai@hotmail.com',
    recipientList: ['chanchaiaksorndet@gmail.com'],
    ccList: ['a_chanchai@hotmail.com'],
    lang: 'th',
    filters: {
      site: 'MM-434',
      shift: 'ALL',
      dateFrom: '',
      dateTo: '',
      selectedDate: null,
      severity: null,
      highRiskOnly: false,
      activeChipLabels: [],
    },
    socRows: [],
    ptwRows: [],
    socPendingRows: [],
    auditRows: [],
  });

  assert.ok(html.includes('From / Reply-To:</strong> a_chanchai@hotmail.com'));
  assert.ok(html.includes('To:</strong> chanchaiaksorndet@gmail.com'));
  assert.ok(html.includes('CC:</strong> a_chanchai@hotmail.com'));
});
