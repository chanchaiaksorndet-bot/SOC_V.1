export type GateStatus = 'pass' | 'warn' | 'fail' | 'pending';

export interface PilotReadinessGate {
  id: string;
  titleTh: string;
  target: string;
  actual: string;
  status: GateStatus;
  detailTh: string;
}

export interface PilotReadinessInput {
  overallCer: number | null;
  ocrSampleCount: number;
  transPct: number | null;
  transTotal: number;
  catPct: number | null;
  catTotal: number;
  aiP95Sec: number | null;
  avgCostPerCard: number | null;
  criticalCaughtCount: number;
  dbConnected: boolean;
  redisConnected: boolean;
  aiConfigured: boolean;
  jwtSecretConfigured: boolean;
  drCheckPassed: boolean | null;
}

export interface PilotReadinessReport {
  gates: PilotReadinessGate[];
  passedCount: number;
  totalGates: number;
  readinessPct: number;
  verdict: 'READY' | 'CAUTION' | 'BLOCKED';
}

/**
 * Evaluates the 6 Go-Live & Pilot UAT acceptance gates from live telemetry & infra health.
 */
export function evaluatePilotReadiness(input: PilotReadinessInput): PilotReadinessReport {
  const gates: PilotReadinessGate[] = [];

  // Gate 1: OCR CER <= 5%
  gates.push({
    id: 'ocr_cer',
    titleTh: 'ความแม่นยำการอ่านลายมือ (OCR CER)',
    target: 'CER ≤ 5.0%',
    actual:
      input.overallCer !== null
        ? `${input.overallCer}% (n=${input.ocrSampleCount})`
        : 'ยังไม่มีข้อมูล OCR',
    status:
      input.overallCer === null
        ? 'pending'
        : input.overallCer <= 5
        ? 'pass'
        : 'warn',
    detailTh:
      input.overallCer === null
        ? 'ให้ผู้ใช้ทดลองถ่ายรูปหรือเขียนลายมือและกดยืนยันเพื่อคำนวณ CER จริง'
        : input.overallCer <= 5
        ? 'ผ่านเกณฑ์พิมพ์เขียว (แม่นยำ ≥ 95%)'
        : 'สูงกว่าเกณฑ์ 5% — แนะนำเพิ่มคำศัพท์เฉพาะใน SSHE Glossary และใช้คิวคนช่วยตรวจควบคู่',
  });

  // Gate 2: Translation Accuracy >= 96%
  gates.push({
    id: 'translation_accuracy',
    titleTh: 'ความถูกต้องของคำแปลตามบริบทงาน (Translation)',
    target: '≥ 96.0%',
    actual:
      input.transPct !== null
        ? `${input.transPct}% (n=${input.transTotal})`
        : 'รอผลตรวจจาก SSHE',
    status:
      input.transPct === null
        ? 'pending'
        : input.transPct >= 96
        ? 'pass'
        : 'warn',
    detailTh:
      input.transPct === null
        ? 'ให้ทีม SSHE ตรวจและอนุมัติบัตรในหน้า Admin Review เพื่อบันทึก Ground Truth'
        : `จับคำแปลเสี่ยง/คำปฏิเสธตกหล่นได้แล้ว ${input.criticalCaughtCount} กรณี (T02 Negation Guard ทำงาน)`,
  });

  // Gate 3: Category Accuracy >= 90%
  gates.push({
    id: 'category_accuracy',
    titleTh: 'ความแม่นยำการแนะนำหมวดหมู่ (Category Advisory)',
    target: '≥ 90.0%',
    actual:
      input.catPct !== null
        ? `${input.catPct}% (n=${input.catTotal})`
        : 'รอผลตรวจจาก SSHE',
    status:
      input.catPct === null
        ? 'pending'
        : input.catPct >= 90
        ? 'pass'
        : 'warn',
    detailTh:
      input.catPct === null
        ? 'วัดผลอัตโนมัติเทียบหมวดหมู่ที่ AI แนะนำกับที่ SSHE อนุมัติ'
        : input.catPct >= 90
        ? 'ผ่านเกณฑ์แนะนำหมวดหมู่อัตโนมัติ'
        : 'ต่ำกว่า 90% — ปรับนิยามคำศัพท์และบริบทในหน้าตั้งค่า Glossary',
  });

  // Gate 4: Latency P95 <= 15s & Cost <= 1.00 THB/card
  const latencyOk = input.aiP95Sec === null || input.aiP95Sec <= 15;
  const costOk = input.avgCostPerCard === null || input.avgCostPerCard <= 1.0;
  gates.push({
    id: 'latency_cost',
    titleTh: 'ความเร็ว AI (P95) และต้นทุนต่อใบ',
    target: 'P95 ≤ 15s · ≤ 1.00 ฿/ใบ',
    actual: `${input.aiP95Sec !== null ? `${input.aiP95Sec}s` : '—'} · ${
      input.avgCostPerCard !== null ? `${input.avgCostPerCard.toFixed(2)} ฿` : '—'
    }`,
    status:
      input.aiP95Sec === null && input.avgCostPerCard === null
        ? 'pending'
        : latencyOk && costOk
        ? 'pass'
        : 'warn',
    detailTh:
      latencyOk && costOk
        ? 'ความเร็วและต้นทุนอยู่ในกรอบงบประมาณ (≤ 4,500 บาท/เดือน ที่ 4,500 ใบ)'
        : 'เกินเกณฑ์ความเร็วหรือต้นทุน — ตรวจสอบขนาดภาพบีบอัดหรือโหมด Smart Form',
  });

  // Gate 5: Production Infra & Security (PostgreSQL + Redis + AI + JWT Secret)
  const infraCoreOk = input.dbConnected && input.aiConfigured;
  const infraFullOk = infraCoreOk && input.jwtSecretConfigured && input.redisConnected;
  gates.push({
    id: 'infra_security',
    titleTh: 'โครงสร้างพื้นฐาน & ความปลอดภัย (DB / Redis / AI / JWT)',
    target: 'PG + Redis + AI + JWT Ready',
    actual: [
      `PG:${input.dbConnected ? 'OK' : 'OFF'}`,
      `Redis:${input.redisConnected ? 'OK' : 'MEM'}`,
      `AI:${input.aiConfigured ? 'OK' : 'OFF'}`,
      `JWT:${input.jwtSecretConfigured ? 'OK' : 'DEV'}`,
    ].join(' · '),
    status: infraFullOk ? 'pass' : infraCoreOk ? 'warn' : 'fail',
    detailTh: infraFullOk
      ? 'เชื่อมต่อ PostgreSQL, Redis, Gemini AI และ JWT Secret ครบพร้อม Production'
      : infraCoreOk
      ? 'ฐานข้อมูลและ AI พร้อมแล้ว (แนะนำตั้งค่า REDIS_URL และ AUTH_JWT_SECRET บน Railway ก่อน Scale)'
      : 'ยังไม่ได้เชื่อมต่อ PostgreSQL หรือ GEMINI_API_KEY บนเซิร์ฟเวอร์',
  });

  // Gate 6: T06 DR & Integrity Verification
  gates.push({
    id: 'dr_safety_t06',
    titleTh: 'การตรวจความสมบูรณ์และป้องกันอีเมลซ้ำ (T06 DR Check)',
    target: 'Passed 100%',
    actual:
      input.drCheckPassed === null
        ? 'ยังไม่รันตรวจสอบ'
        : input.drCheckPassed
        ? 'PASSED'
        : 'FAILED',
    status:
      input.drCheckPassed === null
        ? 'pending'
        : input.drCheckPassed
        ? 'pass'
        : 'fail',
    detailTh:
      input.drCheckPassed === null
        ? 'กดปุ่ม "รัน T06 DR Check" เพื่อตรวจความสมบูรณ์ไฟล์, Report Hash และ Email Guard'
        : input.drCheckPassed
        ? 'ไม่พบไฟล์กำพร้า, Approval Hash ครบถ้วน และ Email Guard ปลอดภัย'
        : 'ตรวจพบรายการที่ไม่ผ่าน T06 กรุณาตรวจสอบรายละเอียดด้านล่างก่อนเปิดใช้งานจริง',
  });

  const passedCount = gates.filter((g) => g.status === 'pass').length;
  const hasFail = gates.some((g) => g.status === 'fail');
  const hasWarnOrPending = gates.some((g) => g.status === 'warn' || g.status === 'pending');

  return {
    gates,
    passedCount,
    totalGates: gates.length,
    readinessPct: Math.round((passedCount / gates.length) * 100),
    verdict: hasFail ? 'BLOCKED' : hasWarnOrPending ? 'CAUTION' : 'READY',
  };
}

export interface NormalizedDrCheckItem {
  name: string;
  passed: boolean;
  detail: string;
}

export interface NormalizedDrCheckResult {
  passed: boolean;
  checks: NormalizedDrCheckItem[];
  failures: string[];
  checked_at?: string;
}

/**
 * Normalizes GET /api/telemetry/dr-check payload (T06DrReport) into render-safe check items.
 */
export function normalizeDrCheckResponse(raw: unknown): NormalizedDrCheckResult {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const failures = Array.isArray(data.failures)
    ? data.failures.map((f) => String(f))
    : [];
  const checkedAt = typeof data.checked_at === 'string' ? data.checked_at : undefined;

  // Support pre-structured checks array if provided
  if (Array.isArray(data.checks)) {
    const checks: NormalizedDrCheckItem[] = data.checks.map((item) => {
      const c = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      return {
        name: String(c.name || 'check'),
        passed: Boolean(c.passed),
        detail: String(c.detail || ''),
      };
    });
    return {
      passed: typeof data.passed === 'boolean' ? data.passed : checks.every((c) => c.passed),
      checks,
      failures,
      checked_at: checkedAt,
    };
  }

  // Standard T06DrReport shape from server/lib/opsChecks.ts
  const emailSafe = Boolean(data.email_sending_safely_disabled);
  const orphanFiles = Number(data.orphan_file_refs ?? 0);
  const badHashes = Number(data.corrupted_report_hashes ?? 0);
  const cardsCount = Number(data.cards_count ?? 0);
  const revisionsCount = Number(data.revisions_count ?? 0);
  const actionsCount = Number(data.actions_count ?? 0);
  const reportsCount = Number(data.reports_count ?? 0);

  const checks: NormalizedDrCheckItem[] = [
    {
      name: 'email_sending_safely_disabled',
      passed: emailSafe,
      detail: emailSafe
        ? 'EMAIL_SENDING_ENABLED ปิดอยู่ (ปลอดภัยไม่ส่งอีเมลซ้ำเมื่อกู้คืน DB)'
        : 'EMAIL_SENDING_ENABLED=true — เสี่ยงส่งอีเมลซ้ำหากใช้ใน Staging/DR',
    },
    {
      name: 'orphan_file_refs',
      passed: orphanFiles === 0,
      detail:
        orphanFiles === 0
          ? 'ไม่พบไฟล์ต้นฉบับกำพร้า (0 broken file references)'
          : `พบ ${orphanFiles} บัตรที่อ้างอิงไฟล์ไม่พบใน soc_files`,
    },
    {
      name: 'report_approval_hashes',
      passed: badHashes === 0,
      detail:
        badHashes === 0
          ? `ลายนิ้วมือ SHA-256 ของรายงานทั้งหมดถูกต้อง (${reportsCount} รายงาน)`
          : `พบ ${badHashes} รายงานที่ SHA-256 approval_hash ไม่ตรงกัน`,
    },
    {
      name: 'database_tables_integrity',
      passed: cardsCount > 0,
      detail: `Cards: ${cardsCount} · Revisions: ${revisionsCount} · Actions: ${actionsCount} · Reports: ${reportsCount}`,
    },
  ];

  const passed =
    typeof data.passed_blueprint_t06 === 'boolean'
      ? data.passed_blueprint_t06
      : checks.every((c) => c.passed);

  return { passed, checks, failures, checked_at: checkedAt };
}
