import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertCardAccess,
  canManageReports,
  canManageSettings,
  canReviewCards,
  type ActorContext,
} from './middleware/actor.ts';
import { computeServerReportHash, mapCardToDto } from './lib/mappers.ts';
import { createActionSchema, createCardSchema, reviewCardSchema } from './routes/cards.ts';
import type { DbSocCard } from './db/schema.ts';

const rigAlphaCard = { siteId: 'RIG-ALPHA', authorId: 'usr-crew-01' };
const rigBravoCard = { siteId: 'RIG-BRAVO', authorId: 'usr-crew-bravo' };

test('T04 RBAC: IT Settings Admin is blocked from reading any SOC card (Separation of Duties)', () => {
  const itAdmin: ActorContext = {
    id: 'usr-it-01',
    name: 'IT Admin',
    role: 'it_settings',
    siteId: 'RIG-ALPHA',
    authenticated: true,
  };
  const decision = assertCardAccess(itAdmin, rigAlphaCard);
  assert.equal(decision.allowed, false);
  assert.equal(canManageSettings(itAdmin), true);
  assert.equal(canReviewCards(itAdmin), false);
});

test('T04 RBAC/IDOR: Crew can read own card only, and cannot access other crew or other rig cards', () => {
  const crewA: ActorContext = {
    id: 'usr-crew-01',
    name: 'Crew Alpha',
    role: 'crew',
    siteId: 'RIG-ALPHA',
    authenticated: true,
  };
  assert.equal(assertCardAccess(crewA, rigAlphaCard).allowed, true);
  assert.equal(assertCardAccess(crewA, { siteId: 'RIG-ALPHA', authorId: 'usr-crew-02' }).allowed, false);
  assert.equal(assertCardAccess(crewA, rigBravoCard).allowed, false);
});

test('T04 RBAC: SSHE Reviewer is scoped strictly to assigned site', () => {
  const reviewer: ActorContext = {
    id: 'usr-sshe-01',
    name: 'SSHE Officer',
    role: 'sshe_reviewer',
    siteId: 'RIG-ALPHA',
    authenticated: true,
  };
  assert.equal(assertCardAccess(reviewer, rigAlphaCard).allowed, true);
  assert.equal(assertCardAccess(reviewer, rigBravoCard).allowed, false);
  assert.equal(canReviewCards(reviewer), true);
  assert.equal(canManageReports(reviewer), true);
  assert.equal(canManageSettings(reviewer), false);
});

test('Executive role redacts reporter identity and raw file_id in card DTO', () => {
  const exec: ActorContext = {
    id: 'usr-exec-01',
    name: 'OIM',
    role: 'executive',
    siteId: 'ALL',
    authenticated: true,
  };
  const now = new Date('2026-12-27T04:00:00.000Z');
  const mockRow: DbSocCard = {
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
    fileId: 'FILE-SOC-2612-0001',
    fileCount: 1,
    rawText: 'ยังไม่ได้เปลี่ยนสลิง',
    confirmedText: 'ยังไม่ได้เปลี่ยนสลิง',
    immediateAction: 'ติดป้ายเตือน',
    modelVersion: 'gemini-2.5-flash',
    illegibleFlag: false,
    needsHumanTranscribe: false,
    blurWarning: false,
    translationDraft: 'Sling has not yet been replaced.',
    immediateActionEn: 'Warning tag applied.',
    approvedEn: 'Sling has not yet been replaced.',
    suggestedCategory: 'Lifting & Rigging',
    category: 'Lifting & Rigging',
    suggestedSeverity: 'High',
    severity: 'High',
    revision: 2,
    reviewerId: 'usr-sshe-01',
    reviewerName: 'นภาวรรณ',
    reviewedAt: now,
    returnReason: null,
    returnField: null,
    negationAlert: ['ยังไม่ได้'],
    aiTranslationAccurate: true,
    aiCategoryAccurate: true,
    criticalErrorCaught: false,
    syncStatus: 'synced',
    syncedAt: now,
    syncAttempts: 1,
    syncError: null,
    createdAt: now,
    updatedAt: now,
  };

  assert.equal(assertCardAccess(exec, mockRow).allowed, true);
  const dto = mapCardToDto(mockRow, [], exec);
  assert.equal(dto.author_id, '[REDACTED]');
  assert.equal(dto.file_id, undefined);
});

test('Server-side SHA-256 report approval hash detects any recipient or attachment mutation (T04)', () => {
  const base = {
    cadence: 'Daily',
    period_label: '27 Dec 2026',
    included_soc_ids: ['SOC-2612-0001'],
    recipient_list: ['oim@offshore.example'],
    summary_note: 'Handover note',
    include_pdf_attachment: true,
  };
  const h1 = computeServerReportHash(base);
  assert.ok(h1.startsWith('SHA256-'));
  assert.equal(h1, computeServerReportHash({ ...base }));
  assert.notEqual(h1, computeServerReportHash({ ...base, recipient_list: ['oim@offshore.example', 'new@offshore.example'] }));
  assert.notEqual(h1, computeServerReportHash({ ...base, include_pdf_attachment: false }));
});

test('Zod request schemas validate valid payloads and reject malformed input', () => {
  assert.equal(
    createCardSchema.safeParse({
      client_id: '550e8400-e29b-41d4-a716-446655440000',
      location_id: 'LOC-A-PD01',
      shift: 'Night',
      language: 'th',
      input_method: 'photo',
      raw_text: 'ยังไม่ได้เปลี่ยนสลิง',
    }).success,
    true
  );

  assert.equal(
    createCardSchema.safeParse({
      client_id: 'x',
      location_id: '',
      shift: 'InvalidShift',
      language: 'fr',
      input_method: 'photo',
    }).success,
    false
  );

  assert.equal(
    reviewCardSchema.safeParse({
      expected_revision: 1,
      decision: 'approve',
      approved_en: 'Damaged sling has not yet been replaced.',
      severity: 'High',
    }).success,
    true
  );

  assert.equal(
    createActionSchema.safeParse({
      description: 'Replace damaged sling',
      owner: 'Deck Foreman',
      due_date: '2026-12-30',
    }).success,
    true
  );
  assert.equal(
    createActionSchema.safeParse({
      description: 'ok',
      owner: 'Deck Foreman',
      due_date: '30-12-2026',
    }).success,
    false
  );
});
