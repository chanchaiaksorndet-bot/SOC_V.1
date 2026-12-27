import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'zlib';
import type { Request, Response } from 'express';
import { gzipCompressionMiddleware } from './middleware/compress.ts';
import { realtimeBus } from './lib/eventBus.ts';
import { createAuditSchema, createPtwSchema } from './routes/operations.ts';
import {
  escapeHtml,
  mapEmailWebhookStatus,
  parseReportHtmlLanguage,
  renderReportHtml,
  sendApprovedReportEmail,
} from './integrations/email.ts';
import { formatActionRow, formatSocApprovedRow } from './integrations/sheets.ts';
import { buildModulesAggregation, getRealtimeSheetsFeed } from './lib/realtimeDashboard.ts';
import type { DbActionItem, DbReportPackage, DbSocCard } from './db/schema.ts';

const now = new Date('2026-12-27T05:00:00.000Z');

const sampleCard: DbSocCard = {
  socId: 'SOC-2612-0001',
  clientId: 'cli-0001',
  siteId: 'RIG-ALPHA',
  locationId: 'LOC-A-PD01',
  shift: 'Night',
  reportDate: '2026-12-26',
  observedAt: now,
  submittedAt: now,
  authorId: 'usr-crew-01',
  authorName: 'สมชาย ใจดี',
  language: 'th',
  inputMethod: 'photo',
  status: '06_approved',
  fileId: 'FILE-1',
  fileCount: 1,
  rawText: 'ยังไม่ได้เปลี่ยนสลิง',
  confirmedText: 'ยังไม่ได้เปลี่ยนสลิง',
  immediateAction: 'ติดป้ายเตือน',
  modelVersion: 'gemini-2.5-flash',
  illegibleFlag: false,
  needsHumanTranscribe: false,
  blurWarning: false,
  translationDraft: 'Damaged lifting sling has not yet been replaced.',
  immediateActionEn: 'Tagged Do Not Use.',
  approvedEn: 'Damaged lifting sling has not yet been replaced.',
  suggestedCategory: 'Lifting & Rigging',
  category: 'Lifting & Rigging',
  suggestedSeverity: 'High',
  severity: 'High',
  revision: 2,
  reviewerId: 'usr-sshe-01',
  reviewerName: 'นภาวรรณ ศรีสุข',
  reviewedAt: now,
  returnReason: null,
  returnField: null,
  negationAlert: ['ยังไม่ได้'],
  aiTranslationAccurate: true,
  aiCategoryAccurate: true,
  criticalErrorCaught: false,
  syncStatus: 'queued',
  syncedAt: null,
  syncAttempts: 0,
  syncError: null,
  createdAt: now,
  updatedAt: now,
};

const sampleAction: DbActionItem = {
  actionId: 'ACT-2612-001',
  socId: 'SOC-2612-0001',
  description: 'Replace lifting sling and check color tag',
  owner: 'Deck Foreman',
  dueDate: '2026-12-29',
  status: 'Open',
  evidence: null,
  verifiedBy: null,
  verifiedAt: null,
  createdAt: now,
};

test('Google Sheets formatSocApprovedRow and formatActionRow follow Blueprint Page 5 column contracts', () => {
  const cardRow = formatSocApprovedRow(sampleCard, '2026-12-27T05:00:00.000Z');
  assert.equal(cardRow.length, 13);
  assert.equal(cardRow[0], 'SOC-2612-0001');
  assert.equal(cardRow[5], 'TH');
  assert.equal(cardRow[6], 'Damaged lifting sling has not yet been replaced.');
  assert.equal(cardRow[10], 'r2');

  const actRow = formatActionRow(sampleAction);
  assert.equal(actRow.length, 9);
  assert.equal(actRow[0], 'ACT-2612-001');
  assert.equal(actRow[1], 'SOC-2612-0001');
  assert.equal(actRow[5], 'Open');
});

test('renderReportHtml escapes XSS payloads and includes report version & approval fingerprint', () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');

  const html = renderReportHtml(
    {
      reportId: 'RPT-2612-D01',
      cadence: 'Daily',
      siteId: 'RIG-ALPHA',
      periodLabel: '27 Dec 2026',
      reportVersion: 2,
      summaryNote: 'Summary <script>bad()</script>',
      approvalHash: 'SHA256-ABCDEF1234567890',
      approvedBy: 'วิชัย พิทักษ์กิจ',
      approvedAt: now,
      recipientList: ['oim@offshore.example'],
    },
    [sampleCard],
    [sampleAction]
  );

  assert.ok(html.includes('RPT-2612-D01'));
  assert.ok(html.includes('v2'));
  assert.ok(html.includes('SHA256-ABCDEF1234567890'));
  assert.ok(html.includes('Damaged lifting sling has not yet been replaced.'));
  assert.ok(html.includes('ACT-2612-001'));
  assert.equal(html.includes('<script>bad()</script>'), false);
});

test('T06 DR Safety Guard prevents live email dispatch when EMAIL_SENDING_ENABLED is not true', async () => {
  const prev = process.env.EMAIL_SENDING_ENABLED;
  process.env.EMAIL_SENDING_ENABLED = 'false';

  const mockReport: DbReportPackage = {
    reportId: 'RPT-2612-D01',
    cadence: 'Daily',
    siteId: 'RIG-ALPHA',
    periodLabel: '27 Dec 2026',
    reportVersion: 1,
    includedSocIds: ['SOC-2612-0001'],
    recipientList: ['oim@offshore.example'],
    summaryNote: 'Test',
    includePdfAttachment: true,
    status: 'Approved',
    approvalHash: 'SHA256-TEST',
    approvedBy: 'Admin',
    approvedAt: now,
    sentAt: null,
    providerId: null,
    providerStatus: null,
    createdAt: now,
    updatedAt: now,
  };

  try {
    const res = await sendApprovedReportEmail({ report: mockReport, html: '<p>test</p>' });
    assert.equal(res.mode, 'staged_disabled');
    assert.equal(res.provider_status, 'staged_disabled');
    assert.ok(res.provider_id.startsWith('STAGED-'));
  } finally {
    if (prev === undefined) delete process.env.EMAIL_SENDING_ENABLED;
    else process.env.EMAIL_SENDING_ENABLED = prev;
  }
});

test('mapEmailWebhookStatus separates accepted_by_provider from delivered_confirmed and bounced', () => {
  assert.equal(mapEmailWebhookStatus('email.delivered'), 'delivered_confirmed');
  assert.equal(mapEmailWebhookStatus('email.bounced'), 'bounced');
  assert.equal(mapEmailWebhookStatus('email.complained'), 'complained');
  assert.equal(mapEmailWebhookStatus('email.sent'), 'accepted_by_provider');
  assert.equal(mapEmailWebhookStatus('unknown.event'), null);
});

test('renderReportHtml supports Thai, English, and Japanese with SVG flag language switcher', () => {
  assert.equal(parseReportHtmlLanguage('th'), 'th');
  assert.equal(parseReportHtmlLanguage('ja'), 'ja');
  assert.equal(parseReportHtmlLanguage('en'), 'en');
  assert.equal(parseReportHtmlLanguage('unknown'), 'en');

  const baseReport = {
    reportId: 'RPT-2612-D02',
    cadence: 'Daily',
    siteId: 'RIG-ALPHA',
    periodLabel: '27 Dec 2026',
    reportVersion: 1,
    summaryNote: '',
    approvalHash: 'SHA256-MULTI123',
    approvedBy: 'Chanchai Aksorndet HSE Team Lead',
    approvedAt: now,
    recipientList: ['lead@offshore.example'],
  };

  const thHtml = renderReportHtml(baseReport, [sampleCard], [sampleAction], 'th');
  assert.ok(thHtml.includes('<html lang="th">'));
  assert.ok(thHtml.includes('รายการบัตรที่ผ่านการอนุมัติแล้ว'));
  assert.ok(thHtml.includes('data-lang-btn="th"'));
  assert.ok(thHtml.includes('data-lang-btn="en"'));
  assert.ok(thHtml.includes('data-lang-btn="ja"'));

  const jaHtml = renderReportHtml(baseReport, [sampleCard], [sampleAction], 'ja');
  assert.ok(jaHtml.includes('<html lang="ja">'));
  assert.ok(jaHtml.includes('承認済み安全観察カード'));
  assert.ok(jaHtml.includes('__setSocReportLang'));
});

test('realtimeDashboard aggregates 200-row PTW, SOC Pending Item, and Audit List feeds accurately', async () => {
  const feed = await getRealtimeSheetsFeed(false);
  assert.equal(feed.ptw.length, 200);
  assert.equal(feed.soc_pending.length, 200);
  assert.equal(feed.audit_list.length, 200);

  const agg = buildModulesAggregation({
    feed,
    siteFilter: 'ALL',
    shiftFilter: 'ALL',
    todayIso: '2026-12-27',
  });
  assert.equal(agg.ptw.total, 200);
  assert.equal(agg.soc_pending.total, 200);
  assert.equal(agg.audit_list.total, 200);
  assert.ok(agg.ptw.by_type.length >= 5);
  assert.ok(agg.audit_list.compliance_pct > 0);
});

test('gzipCompressionMiddleware compresses large JSON payloads and skips small payloads', () => {
  const mw = gzipCompressionMiddleware(512);
  const headers = new Map<string, string>();
  let sentBody: unknown = null;

  const mockReq = {
    method: 'GET',
    headers: { 'accept-encoding': 'gzip, deflate, br' },
  } as unknown as Request;

  const mockRes = {
    headersSent: false,
    statusCode: 200,
    setHeader: (k: string, v: string) => headers.set(k.toLowerCase(), String(v)),
    getHeader: (k: string) => headers.get(k.toLowerCase()),
    vary: (v: string) => headers.set('vary', v),
    send: function (body: unknown) {
      sentBody = body;
      return this;
    },
  } as unknown as Response;

  mw(mockReq, mockRes, () => {});
  const largePayload = JSON.stringify({ rows: Array.from({ length: 80 }, (_, i) => ({ id: i, text: 'Offshore SSHE observation' })) });
  mockRes.setHeader('Content-Type', 'application/json; charset=utf-8');
  mockRes.send(largePayload);

  assert.equal(headers.get('content-encoding'), 'gzip');
  assert.ok(Buffer.isBuffer(sentBody));
  assert.ok((sentBody as Buffer).byteLength < Buffer.byteLength(largePayload) * 0.4);
  assert.equal(zlib.gunzipSync(sentBody as Buffer).toString('utf8'), largePayload);
});

test('P2 & P3: PTW/Audit Zod schemas validate payloads and realtimeBus pushes SSE events', () => {
  const validPtw = createPtwSchema.safeParse({
    permit_type: 'Hot Work',
    work_description: 'Weld pipe rack bracket at East Pipe Deck',
    performing_authority: 'Deck Foreman',
    simops_conflict: 'Checked / Mitigated',
    isolation_loto: 'Required & Verified',
  });
  assert.equal(validPtw.success, true);

  const validAudit = createAuditSchema.safeParse({
    area_zone: 'Drill Floor',
    audit_type: 'DROPS Inspection',
    finding_type: 'Minor Non-Conformance',
    finding_description: 'Missing split pin on floodlight bracket',
    risk_rating: 'High',
    action_owner: 'Rig Mechanic Lead',
  });
  assert.equal(validAudit.success, true);

  const received: string[] = [];
  const unsub = realtimeBus.subscribe((evt) => received.push(`${evt.topic}:${evt.action}:${evt.id}`));
  realtimeBus.publish({ topic: 'ptw', action: 'created', id: 'PTW-2612-TEST', siteId: 'RIG-ALPHA' });
  unsub();
  realtimeBus.publish({ topic: 'ptw', action: 'updated', id: 'PTW-2612-IGNORED' });
  assert.deepEqual(received, ['ptw:created:PTW-2612-TEST']);
});
