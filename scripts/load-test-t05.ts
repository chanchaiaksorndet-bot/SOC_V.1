import crypto from 'crypto';
import dotenv from 'dotenv';
import { evaluateT05Metrics } from '../server/lib/opsChecks.ts';

dotenv.config({ path: '.env.local' });
dotenv.config();

const TARGET_URL = (process.env.TARGET_URL || 'http://localhost:3000').replace(/\/+$/, '');
const TOTAL_CARDS = Math.max(1, Number(process.env.TOTAL_CARDS || 200));
const CONCURRENCY = Math.max(1, Math.min(50, Number(process.env.CONCURRENCY || 10)));
const LOGIN_EMAIL = process.env.LOAD_TEST_EMAIL || 'somchai@rig-alpha.offshore.local';
const LOGIN_PASSWORD = process.env.LOAD_TEST_PASSWORD || 'SmartSoc#2026';
const ADMIN_EMAIL = process.env.LOAD_TEST_ADMIN_EMAIL || 'wichai@rig-alpha.offshore.local';
const ADMIN_PASSWORD = process.env.LOAD_TEST_ADMIN_PASSWORD || 'SmartSoc#2026';
const CLEANUP_AFTER = process.env.CLEANUP_AFTER !== 'false';

async function runLoadTest() {
  console.log(`\n=== SMART SOC T05 Load Test ===`);
  console.log(`Target: ${TARGET_URL} | Total Cards: ${TOTAL_CARDS} | Concurrency: ${CONCURRENCY}`);

  // 1. Authenticate via JWT
  const loginRes = await fetch(`${TARGET_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: LOGIN_EMAIL, password: LOGIN_PASSWORD }),
  });
  if (!loginRes.ok) {
    throw new Error(`Login failed (${loginRes.status}): ${await loginRes.text()}`);
  }
  const { token } = (await loginRes.json()) as { token: string };
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  const latenciesMs: number[] = [];
  let succeeded = 0;
  let failed = 0;
  const createdClientIds: Array<{ clientId: string; socId: string }> = [];

  // 2. Concurrent shift-change burst submission
  let nextIndex = 0;
  const worker = async () => {
    while (true) {
      const idx = nextIndex++;
      if (idx >= TOTAL_CARDS) break;

      const clientId = `t05-${Date.now()}-${idx}-${crypto.randomBytes(3).toString('hex')}`;
      const t0 = performance.now();
      try {
        const res = await fetch(`${TARGET_URL}/api/cards`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            client_id: clientId,
            location_id: 'LOC-A-PD01',
            shift: idx % 2 === 0 ? 'Day' : 'Night',
            language: idx % 3 === 0 ? 'th' : idx % 3 === 1 ? 'en' : 'ms',
            input_method: 'smart_form',
            raw_text: `[T05 Load #${idx + 1}] ยังไม่ได้ติดตั้งการ์ดป้องกันท่อบริเวณ Pipe Deck`,
            immediate_action: 'ติดป้ายเตือนชั่วคราว',
            file_count: 0,
          }),
        });
        const elapsed = performance.now() - t0;
        latenciesMs.push(elapsed);
        if (res.ok) {
          const body = (await res.json()) as { card?: { soc_id: string } };
          succeeded++;
          if (idx < 5 && body.card?.soc_id) {
            createdClientIds.push({ clientId, socId: body.card.soc_id });
          }
        } else {
          failed++;
        }
      } catch {
        latenciesMs.push(performance.now() - t0);
        failed++;
      }
    }
  };

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  // 3. T03/T05 Idempotency duplicate verification on first 5 cards
  let idempotencyDuplicates = 0;
  for (const item of createdClientIds) {
    const dupRes = await fetch(`${TARGET_URL}/api/cards`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        client_id: item.clientId,
        location_id: 'LOC-A-PD01',
        shift: 'Day',
        language: 'th',
        input_method: 'smart_form',
        raw_text: 'Duplicate resend check',
        file_count: 0,
      }),
    });
    if (dupRes.ok) {
      const dupData = (await dupRes.json()) as { card?: { soc_id: string }; idempotent_hit?: boolean };
      if (!dupData.idempotent_hit || dupData.card?.soc_id !== item.socId) {
        idempotencyDuplicates++;
      }
    }
  }

  const report = evaluateT05Metrics({
    latenciesMs,
    succeeded,
    failed,
    idempotencyDuplicates,
  });

  let cleanupSummary: { deleted_t05_cards: number } | null = null;
  if (CLEANUP_AFTER) {
    const adminLoginRes = await fetch(`${TARGET_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    if (adminLoginRes.ok) {
      const { token: adminToken } = (await adminLoginRes.json()) as { token: string };
      const cleanRes = await fetch(`${TARGET_URL}/api/cards/t05-cleanup`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (cleanRes.ok) {
        cleanupSummary = (await cleanRes.json()) as { deleted_t05_cards: number };
      }
    }
  }

  console.log(JSON.stringify({ ...report, cleanup: cleanupSummary }, null, 2));
  if (!report.passed_blueprint_t05) {
    process.exit(1);
  }
}

runLoadTest().catch((err) => {
  console.error('T05 Load Test failed:', err);
  process.exit(1);
});
