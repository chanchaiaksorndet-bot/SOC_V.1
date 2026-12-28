import type { UiLanguage } from '../../lib/i18n';

export interface LabelCount {
  label: string;
  count: number;
}

export interface SocLiveCardRow {
  soc_id: string;
  report_date: string;
  shift: string;
  site_id: string;
  location_id: string;
  language?: string;
  category: string;
  severity: string;
  summary: string;
  immediate_action?: string;
  reviewer?: string;
  revision?: string;
  sync_status?: string;
}

export interface RealtimePayload {
  server_time: string;
  db_latency_ms: number;
  ops_storage?: 'postgres' | 'snapshot';
  sse_enabled?: boolean;
  filters: { site: string; shift: string };
  soc_live: {
    total_cards: number;
    approved_cards: number;
    day_cards: number;
    night_cards: number;
    high_critical: number;
    critical: number;
    high: number;
    positive_count: number;
    actions_total: number;
    actions_open: number;
    actions_closed: number;
    actions_overdue: number;
    worker_queue: Record<string, number>;
    by_category: Array<{ label: string; total: number; high_crit: number }>;
    by_severity: Array<{ severity: string; total: number; day: number; night: number }>;
    daily_trend: Array<{ date: string; total: number; day: number; night: number }>;
    recent_cards: SocLiveCardRow[];
  };
  modules: {
    spreadsheet_url: string;
    sheets_source: 'google_sheets_live' | 'synced_sheet_snapshot';
    sheets_synced_at: string;
    ptw: {
      total: number;
      active_or_pending: number;
      high_risk_permits: number;
      suspended: number;
      simops_hold: number;
      closed: number;
      closure_pct: number;
      by_type: LabelCount[];
      by_status: LabelCount[];
      rows: Array<Record<string, string>>;
    };
    soc_pending: {
      total: number;
      actionable: number;
      high_critical: number;
      overdue: number;
      returned: number;
      pending_verify: number;
      by_stage: LabelCount[];
      by_severity: LabelCount[];
      by_category: LabelCount[];
      rows: Array<Record<string, string>>;
    };
    audit_list: {
      total: number;
      open_total: number;
      major_nc: number;
      overdue: number;
      closed: number;
      compliant: number;
      compliance_pct: number;
      closure_pct: number;
      by_type: LabelCount[];
      by_finding: LabelCount[];
      by_status: LabelCount[];
      rows: Array<Record<string, string>>;
    };
  };
}

export type FeedTab = 'ptw' | 'soc_pending' | 'audit_list' | 'soc_live';

export interface CrossFilterState {
  category: string | null;
  ptwType: string | null;
  ptwStatus: string | null;
  pendingStage: string | null;
  auditFinding: string | null;
  auditStatus: string | null;
  severity: string | null;
  selectedDate: string | null;
  dateFrom: string;
  dateTo: string;
}

export const EMPTY_FILTERS: CrossFilterState = {
  category: null,
  ptwType: null,
  ptwStatus: null,
  pendingStage: null,
  auditFinding: null,
  auditStatus: null,
  severity: null,
  selectedDate: null,
  dateFrom: '',
  dateTo: '',
};

export interface RealtimeDashboardLabels {
  liveBadge: string;
  pausedBadge: string;
  lastSync: string;
  refreshNow: string;
  openSheet: string;
  allSites: string;
  kpiApprovedSoc: string;
  kpiHighCrit: string;
  kpiPtw: string;
  kpiPending: string;
  kpiAudit: string;
  kpiClosure: string;
  chartSocPareto: string;
  chartPtwTypes: string;
  chartAuditCompliance: string;
  chartDailyTrend: string;
  chartPendingStages: string;
  drilldownTitle: string;
  searchPlaceholder: string;
  highRiskOnly: string;
  showing: string;
  of: string;
  rowsUnit: string;
  sourceLive: string;
  sourceSynced: string;
  loading: string;
  errorLoad: string;
  powerBiHint: string;
  clearAll: string;
  exportCsv: string;
  dateRange: string;
  allDates: string;
  last7d: string;
  severitySlicer: string;
  allSeverities: string;
  detailTitle: string;
  copyId: string;
  copied: string;
  openInReview: string;
  prevRecord: string;
  nextRecord: string;
  clickRowHint: string;
  overdueAlert: string;
}

export const LABELS: Record<UiLanguage, RealtimeDashboardLabels> = {
  th: {
    liveBadge: 'อัปเดตสด REAL-TIME',
    pausedBadge: 'หยุดพักอัตโนมัติ',
    lastSync: 'อัปเดตล่าสุด',
    refreshNow: 'รีเฟรชทันที',
    openSheet: 'เปิด Google Sheet',
    allSites: 'ทุกแท่น',
    kpiApprovedSoc: 'Total SOC Cards',
    kpiHighCrit: 'ความเสี่ยงสูง / วิกฤต',
    kpiPtw: 'Total PTW Register',
    kpiPending: 'คิว SOC ค้างดำเนินการ',
    kpiAudit: 'รายการตรวจ Audit List',
    kpiClosure: 'อัตราปิดงาน & ระบบ',
    chartSocPareto: 'สัดส่วนบัตร SOC ตามหมวดหมู่ (คลิกเพื่อกรอง)',
    chartPtwTypes: 'PTW by Type',
    chartAuditCompliance: 'ผลตรวจ Audit Compliance (คลิกชิ้นกราฟเพื่อกรอง)',
    chartDailyTrend: 'แนวโน้มบัตร SOC รายวัน (คลิกจุดวันที่เพื่อกรอง)',
    chartPendingStages: 'คิว SOC Pending แยกตามขั้นตอน & ระดับเสี่ยง (คลิกกรอง)',
    drilldownTitle: 'ตารางข้อมูลสดสไตล์ Power BI (คลิกแถวเพื่อดูรายละเอียดเต็ม)',
    searchPlaceholder: 'ค้นหารหัส, พื้นที่, รายละเอียด หรือผู้รับผิดชอบ...',
    highRiskOnly: 'เฉพาะเสี่ยงสูง / เลยกำหนด',
    showing: 'แสดง',
    of: 'จาก',
    rowsUnit: 'รายการ',
    sourceLive: 'PostgreSQL + Google Sheets สด',
    sourceSynced: 'PostgreSQL สด + ชุดข้อมูล 200×3 แถว',
    loading: 'กำลังเชื่อมต่อข้อมูล Real-time...',
    errorLoad: 'ไม่สามารถดึงข้อมูล Real-time ได้ (กรุณาตรวจสอบการเชื่อมต่อ)',
    powerBiHint: 'โหมด Power BI Interactive: คลิกที่กราฟ Donut แท่งข้อมูล หรือแถวตาราง เพื่อกรองและเปิดดูรายละเอียดแต่ละรายการได้ทันที',
    clearAll: 'ล้างตัวกรองทั้งหมด',
    exportCsv: 'Export CSV',
    dateRange: 'ช่วงวันที่',
    allDates: 'ทุกวัน',
    last7d: '7 วันล่าสุด',
    severitySlicer: 'ระดับเสี่ยง',
    allSeverities: 'ทุกระดับ',
    detailTitle: 'รายละเอียดข้อมูลเชิงลึก (Record Inspector)',
    copyId: 'คัดลอกรหัส',
    copied: 'คัดลอกแล้ว',
    openInReview: 'เปิดในหน้าตรวจบัตร SSHE',
    prevRecord: 'ก่อนหน้า',
    nextRecord: 'ถัดไป',
    clickRowHint: 'คลิกแถวใดก็ได้เพื่อเปิดแผงรายละเอียด',
    overdueAlert: 'รายการนี้เลยกำหนดส่งมอบ (Overdue) กรุณาติดตามเร่งด่วน',
  },
  en: {
    liveBadge: 'REAL-TIME LIVE',
    pausedBadge: 'AUTO-SYNC PAUSED',
    lastSync: 'Last sync',
    refreshNow: 'Refresh Now',
    openSheet: 'Open Google Sheet',
    allSites: 'All Rigs',
    kpiApprovedSoc: 'Total SOC Cards',
    kpiHighCrit: 'High & Critical Risk',
    kpiPtw: 'Total PTW Register',
    kpiPending: 'SOC Pending Queue',
    kpiAudit: 'Audit List Findings',
    kpiClosure: 'Action Closure & Health',
    chartSocPareto: 'SOC Categories (Click bar to cross-filter)',
    chartPtwTypes: 'PTW by Type',
    chartAuditCompliance: 'Audit Compliance Donut (Click slice to filter)',
    chartDailyTrend: 'Daily Approved SOC Trend (Click date to filter)',
    chartPendingStages: 'SOC Pending Backlog (Click stage or risk)',
    drilldownTitle: 'Interactive Operational Explorer (Click any row to inspect)',
    searchPlaceholder: 'Search ID, location, description, owner...',
    highRiskOnly: 'High Risk / Overdue Only',
    showing: 'Showing',
    of: 'of',
    rowsUnit: 'rows',
    sourceLive: 'PostgreSQL + Google Sheets Live',
    sourceSynced: 'PostgreSQL Live + Synced 200×3 Sheet Feed',
    loading: 'Connecting real-time telemetry...',
    errorLoad: 'Unable to fetch real-time telemetry.',
    powerBiHint: 'Power BI Interactive Mode: Click any chart bar, donut slice, date point, or table row to cross-filter and drill into full details.',
    clearAll: 'Clear All Filters',
    exportCsv: 'Export CSV',
    dateRange: 'Date Range',
    allDates: 'All Dates',
    last7d: 'Last 7d',
    severitySlicer: 'Severity',
    allSeverities: 'All',
    detailTitle: 'Record Detail Inspector',
    copyId: 'Copy ID',
    copied: 'Copied',
    openInReview: 'Open in SSHE Review',
    prevRecord: 'Previous',
    nextRecord: 'Next',
    clickRowHint: 'Click any row to open detail drawer',
    overdueAlert: 'This item is past due (Overdue) — immediate follow-up recommended.',
  },
  ja: {
    liveBadge: 'リアルタイム稼働中',
    pausedBadge: '自動更新一時停止',
    lastSync: '最終更新',
    refreshNow: '今すぐ更新',
    openSheet: 'Google Sheetを開く',
    allSites: '全リグ',
    kpiApprovedSoc: 'Total SOC Cards',
    kpiHighCrit: '高・重大リスク',
    kpiPtw: 'Total PTW Register',
    kpiPending: 'SOC保留キュー',
    kpiAudit: '監査リスト (Audit)',
    kpiClosure: '処置完了率・稼働状態',
    chartSocPareto: 'SOC区分別内訳（バーをクリックして絞り込み）',
    chartPtwTypes: 'PTW by Type',
    chartAuditCompliance: '監査適合率（円グラフをクリックして絞り込み）',
    chartDailyTrend: '日別SOC承認推移（日付をクリックして絞り込み）',
    chartPendingStages: 'SOC保留ステータス・リスク別（クリック絞り込み）',
    drilldownTitle: 'インタラクティブ運用一覧（行をクリックして詳細表示）',
    searchPlaceholder: 'ID・エリア・内容・担当者で検索...',
    highRiskOnly: '高リスク・期限超過のみ',
    showing: '表示中',
    of: '/',
    rowsUnit: '件',
    sourceLive: 'PostgreSQL + Google Sheets ライブ連携',
    sourceSynced: 'PostgreSQL ライブ + 200×3シート同期',
    loading: 'リアルタイムデータを読み込み中...',
    errorLoad: 'リアルタイムデータの取得に失敗しました。',
    powerBiHint: 'Power BIモード：グラフのバー・ドーナツ・日付・行をクリックすると即座にクロスフィルタ＆詳細表示されます。',
    clearAll: 'フィルタを全解除',
    exportCsv: 'CSV出力',
    dateRange: '期間',
    allDates: '全期間',
    last7d: '直近7日',
    severitySlicer: 'リスク',
    allSeverities: 'すべて',
    detailTitle: 'レコード詳細インスペクター',
    copyId: 'IDをコピー',
    copied: 'コピー完了',
    openInReview: 'SSHE審査画面で開く',
    prevRecord: '前へ',
    nextRecord: '次へ',
    clickRowHint: '行をクリックすると詳細パネルが開きます',
    overdueAlert: '期限超過（Overdue）の項目です。速やかな対応が必要です。',
  },
};

export function badgeClass(value: string): string {
  const v = (value || '').toLowerCase();
  if (v.includes('critical') || v.includes('major') || v.includes('overdue') || v.includes('suspended') || v.includes('hold')) {
    return 'bg-red-100 text-red-800 border-red-200';
  }
  if (v.includes('high') || v.includes('open') || v.includes('returned') || v.includes('pending')) {
    return 'bg-amber-100 text-amber-900 border-amber-200';
  }
  if (v.includes('closed') || v.includes('compliant') || v.includes('approved') || v.includes('low')) {
    return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  }
  return 'bg-sky-100 text-sky-900 border-sky-200';
}

const CSV_FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeCsvCell(val: unknown): string {
  let str = String(val ?? '');
  if (CSV_FORMULA_PREFIX.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadRowsCsv(filename: string, rows: Array<Record<string, unknown>>) {
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => headers.map((h) => escapeCsvCell(r[h])).join(',')),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
