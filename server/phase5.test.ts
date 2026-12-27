import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePercentile,
  evaluateT05Metrics,
  evaluateT06DrChecks,
} from './lib/opsChecks.ts';

test('computePercentile calculates P50 and P95 accurately', () => {
  const samples = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000];
  assert.equal(computePercentile(samples, 50), 500);
  assert.equal(computePercentile(samples, 95), 1000);
  assert.equal(computePercentile([], 95), 0);
});

test('evaluateT05Metrics passes when >=98% success, P95 <=2000ms, and 0 duplicates', () => {
  const pass = evaluateT05Metrics({
    latenciesMs: [80, 120, 150, 220, 310],
    succeeded: 200,
    failed: 0,
    idempotencyDuplicates: 0,
  });
  assert.equal(pass.passed_blueprint_t05, true);
  assert.equal(pass.success_rate_pct, 100);
  assert.equal(pass.failures.length, 0);

  const fail = evaluateT05Metrics({
    latenciesMs: [2500, 3100],
    succeeded: 90,
    failed: 10,
    idempotencyDuplicates: 2,
  });
  assert.equal(fail.passed_blueprint_t05, false);
  assert.equal(fail.failures.length, 3);
});

test('evaluateT06DrChecks enforces disabled email sending, intact file refs, and valid approval hashes', () => {
  const pass = evaluateT06DrChecks({
    emailSendingEnabled: false,
    orphanFileRefs: 0,
    corruptedReportHashes: 0,
    cardsCount: 32,
    revisionsCount: 54,
    actionsCount: 6,
    reportsCount: 2,
  });
  assert.equal(pass.passed_blueprint_t06, true);
  assert.equal(pass.email_sending_safely_disabled, true);

  const fail = evaluateT06DrChecks({
    emailSendingEnabled: true,
    orphanFileRefs: 2,
    corruptedReportHashes: 1,
    cardsCount: 32,
    revisionsCount: 54,
    actionsCount: 6,
    reportsCount: 2,
  });
  assert.equal(fail.passed_blueprint_t06, false);
  assert.equal(fail.failures.length, 3);
});
