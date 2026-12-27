import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  Filter,
  MousePointerClick,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import { useSocStore } from '../context/SocStore';
import { apiUrl, getApiHeaders } from '../lib/api';
import { useUiLanguage, type UiLanguage } from '../lib/i18n';

interface LabelCount {
  label: string;
  count: number;
}

interface SocLiveCardRow {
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

interface RealtimePayload {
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

type FeedTab = 'ptw' | 'soc_pending' | 'audit_list' | 'soc_live';

interface CrossFilterState {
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

const EMPTY_FILTERS: CrossFilterState = {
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

const LABELS: Record<
  UiLanguage,
  {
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
> = {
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
    chartPtwTypes: 'ใบอนุญาต PTW แยกตามประเภทงาน (คลิกเพื่อกรอง)',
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
    chartPtwTypes: 'PTW Permits by Work Type (Click to filter)',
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
    chartPtwTypes: 'PTW作業区分別（クリックして絞り込み）',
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

function badgeClass(value: string): string {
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

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadRowsCsv(filename: string, rows: Array<Record<string, unknown>>) {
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

export default function RealtimeOpsDashboard({
  shiftFilter,
  onShiftChange,
}: {
  shiftFilter: 'ALL' | 'Day' | 'Night';
  onShiftChange?: (next: 'ALL' | 'Day' | 'Night') => void;
}) {
  const { activeUser, setRoute, setSelectedCardId } = useSocStore();
  const { uiLang, t } = useUiLanguage();
  const L = LABELS[uiLang];

  const [siteFilter, setSiteFilter] = useState<'ALL' | 'MM-434' | 'RIG-BRAVO'>(
    activeUser.siteId === 'MM-434' || activeUser.siteId === 'RIG-BRAVO' ? activeUser.siteId : 'ALL'
  );
  const [intervalSec, setIntervalSec] = useState<0 | 5 | 10 | 30>(10);
  const [data, setData] = useState<RealtimePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [lastTickTime, setLastTickTime] = useState<string>('');
  const [feedTab, setFeedTab] = useState<FeedTab>('ptw');
  const [search, setSearch] = useState('');
  const [highRiskOnly, setHighRiskOnly] = useState(false);

  // Power BI Cross-Filters & Slicers
  const [filters, setFilters] = useState<CrossFilterState>(EMPTY_FILTERS);
  // Slide-over Detail Inspector state
  const [selectedRecordIdx, setSelectedRecordIdx] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  // P3 SSE Live Push connection state
  const [sseConnected, setSseConnected] = useState(false);
  // P2 PTW / Audit Live CRUD Modal & Status update state
  const [createModal, setCreateModal] = useState<'ptw' | 'audit' | null>(null);
  const [crudBusy, setCrudBusy] = useState(false);
  const [crudNotice, setCrudNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [ptwForm, setPtwForm] = useState({
    permit_type: 'Hot Work',
    site_id: 'MM-434',
    location_id: 'LOC-A-PD01',
    shift: 'Day',
    work_description: '',
    performing_authority: 'Deck Foreman',
    simops_conflict: 'No',
    isolation_loto: 'Required & Verified',
  });
  const [auditForm, setAuditForm] = useState({
    site_id: 'MM-434',
    area_zone: 'Pipe Deck',
    audit_type: 'DROPS Inspection',
    finding_type: 'Observation',
    risk_rating: 'Medium',
    finding_description: '',
    action_owner: 'Deck Foreman (MM-434)',
  });

  const canManageOps = activeUser.role === 'sshe_reviewer' || activeUser.role === 'sshe_admin';
  const canCreatePtw = activeUser.role !== 'it_settings' && activeUser.role !== 'executive';

  const actorHeaders = useMemo(
    () =>
      getApiHeaders({
        id: activeUser.id,
        name: activeUser.name,
        role: activeUser.role,
        siteId: activeUser.siteId,
      }),
    [activeUser.id, activeUser.name, activeUser.role, activeUser.siteId]
  );

  const fetchRealtime = useCallback(
    async (force = false) => {
      if (force) setRefreshing(true);
      try {
        const params = new URLSearchParams({
          site: siteFilter,
          shift: shiftFilter,
          ...(force ? { refresh: '1' } : {}),
        });
        const res = await fetch(apiUrl(`/api/telemetry/realtime-dashboard?${params.toString()}`), {
          headers: actorHeaders,
          credentials: 'include',
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || `HTTP ${res.status}`);
        }
        const json = (await res.json()) as RealtimePayload;
        setData(json);
        setError('');
        setLastTickTime(
          new Date().toLocaleTimeString('th-TH', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : L.errorLoad);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [actorHeaders, siteFilter, shiftFilter, L.errorLoad]
  );

  useEffect(() => {
    void fetchRealtime(false);
  }, [fetchRealtime]);

  // P3: Subscribe to Server-Sent Events (/api/telemetry/stream) for instant push updates
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource(apiUrl('/api/telemetry/stream'), { withCredentials: true });
    const onConnected = () => setSseConnected(true);
    const onUpdate = () => {
      void fetchRealtime(false);
    };
    es.addEventListener('connected', onConnected);
    es.addEventListener('update', onUpdate);
    es.onerror = () => {
      setSseConnected(false);
    };
    return () => {
      es.removeEventListener('connected', onConnected);
      es.removeEventListener('update', onUpdate);
      es.close();
      setSseConnected(false);
    };
  }, [fetchRealtime]);

  const handleCreatePtw = async (e: React.FormEvent) => {
    e.preventDefault();
    setCrudBusy(true);
    setCrudNotice(null);
    try {
      const res = await fetch(apiUrl('/api/ops/ptw'), {
        method: 'POST',
        headers: { ...actorHeaders, 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(ptwForm),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setCreateModal(null);
      setPtwForm((f) => ({ ...f, work_description: '' }));
      setFeedTab('ptw');
      setCrudNotice({ type: 'success', text: `Created ${json.ptw?.PTW_No || 'PTW'} in PostgreSQL (live SSE push)` });
      void fetchRealtime(true);
    } catch (err) {
      setCrudNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to create PTW' });
    } finally {
      setCrudBusy(false);
    }
  };

  const handleCreateAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCrudBusy(true);
    setCrudNotice(null);
    try {
      const res = await fetch(apiUrl('/api/ops/audits'), {
        method: 'POST',
        headers: { ...actorHeaders, 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(auditForm),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setCreateModal(null);
      setAuditForm((f) => ({ ...f, finding_description: '' }));
      setFeedTab('audit_list');
      setCrudNotice({ type: 'success', text: `Created ${json.audit?.Audit_ID || 'Audit'} in PostgreSQL (live SSE push)` });
      void fetchRealtime(true);
    } catch (err) {
      setCrudNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to create Audit' });
    } finally {
      setCrudBusy(false);
    }
  };

  const handleUpdateRecordStatus = async (kind: 'ptw' | 'audit', id: string, nextStatus: string) => {
    setCrudBusy(true);
    setCrudNotice(null);
    try {
      const endpoint =
        kind === 'ptw'
          ? `/api/ops/ptw/${encodeURIComponent(id)}`
          : `/api/ops/audits/${encodeURIComponent(id)}`;
      const res = await fetch(apiUrl(endpoint), {
        method: 'PATCH',
        headers: { ...actorHeaders, 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setCrudNotice({ type: 'success', text: `Updated ${id} → ${nextStatus}` });
      void fetchRealtime(true);
    } catch (err) {
      setCrudNotice({ type: 'error', text: err instanceof Error ? err.message : 'Status update failed' });
    } finally {
      setCrudBusy(false);
    }
  };

  useEffect(() => {
    if (intervalSec === 0) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchRealtime(false);
      }
    }, intervalSec * 1000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchRealtime(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [intervalSec, fetchRealtime]);

  const todayIso = useMemo(
    () => new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10),
    []
  );

  const matchesDateFilters = useCallback(
    (rowDate: string | undefined) => {
      if (!rowDate) return true;
      if (filters.selectedDate && rowDate !== filters.selectedDate) return false;
      if (filters.dateFrom && rowDate < filters.dateFrom) return false;
      if (filters.dateTo && rowDate > filters.dateTo) return false;
      return true;
    },
    [filters.selectedDate, filters.dateFrom, filters.dateTo]
  );

  // Cross-filtered datasets per module (Power BI reactive computation!)
  const crossFiltered = useMemo(() => {
    if (!data) {
      return {
        soc: [] as SocLiveCardRow[],
        ptw: [] as Array<Record<string, string>>,
        socPending: [] as Array<Record<string, string>>,
        auditList: [] as Array<Record<string, string>>,
      };
    }

    const soc = data.soc_live.recent_cards.filter((r) => {
      if (!matchesDateFilters(r.report_date)) return false;
      if (filters.category && r.category !== filters.category) return false;
      if (filters.severity && r.severity !== filters.severity) return false;
      if (highRiskOnly && r.severity !== 'Critical' && r.severity !== 'High') return false;
      return true;
    });

    const ptw = data.modules.ptw.rows.filter((r) => {
      if (!matchesDateFilters(r.Issue_Date)) return false;
      if (filters.ptwType && r.Permit_Type !== filters.ptwType) return false;
      if (filters.ptwStatus && r.Status !== filters.ptwStatus) return false;
      if (highRiskOnly) {
        const isHot =
          r.Permit_Type === 'Hot Work' ||
          r.Permit_Type === 'Confined Space' ||
          r.Status === 'Suspended' ||
          r.SIMOPS_Conflict === 'Hold - Review';
        if (!isHot) return false;
      }
      return true;
    });

    const socPending = data.modules.soc_pending.rows.filter((r) => {
      if (!matchesDateFilters(r.Report_Date)) return false;
      if (filters.category && r.Category !== filters.category) return false;
      if (filters.pendingStage && r.Pending_Stage !== filters.pendingStage) return false;
      if (filters.severity && r.Severity !== filters.severity) return false;
      if (highRiskOnly) {
        const isHigh =
          r.Severity === 'Critical' ||
          r.Severity === 'High' ||
          (Boolean(r.Due_Date) && r.Due_Date < todayIso);
        if (!isHigh) return false;
      }
      return true;
    });

    const auditList = data.modules.audit_list.rows.filter((r) => {
      if (!matchesDateFilters(r.Audit_Date)) return false;
      if (filters.auditFinding && r.Finding_Type !== filters.auditFinding) return false;
      if (filters.auditStatus && r.Status !== filters.auditStatus) return false;
      if (filters.severity && r.Risk_Rating !== filters.severity) return false;
      if (highRiskOnly) {
        const isMajor =
          r.Finding_Type === 'Major Non-Conformance' ||
          r.Risk_Rating === 'Critical' ||
          r.Risk_Rating === 'High' ||
          r.Status === 'Overdue';
        if (!isMajor) return false;
      }
      return true;
    });

    return { soc, ptw, socPending, auditList };
  }, [data, filters, highRiskOnly, matchesDateFilters, todayIso]);

  const filteredTableRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list: Array<Record<string, unknown>> =
      feedTab === 'ptw'
        ? crossFiltered.ptw
        : feedTab === 'soc_pending'
        ? crossFiltered.socPending
        : feedTab === 'audit_list'
        ? crossFiltered.auditList
        : (crossFiltered.soc as unknown as Array<Record<string, unknown>>);

    if (!q) return list;
    return list.filter((r) => Object.values(r).join(' ').toLowerCase().includes(q));
  }, [crossFiltered, feedTab, search]);

  // Active filter chips for Power BI ribbon
  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; onClear: () => void }> = [];
    if (filters.category) {
      chips.push({
        key: 'cat',
        label: `Category: ${filters.category}`,
        onClear: () => setFilters((f) => ({ ...f, category: null })),
      });
    }
    if (filters.ptwType) {
      chips.push({
        key: 'ptwType',
        label: `PTW Type: ${filters.ptwType}`,
        onClear: () => setFilters((f) => ({ ...f, ptwType: null })),
      });
    }
    if (filters.ptwStatus) {
      chips.push({
        key: 'ptwStatus',
        label: `PTW Status: ${filters.ptwStatus}`,
        onClear: () => setFilters((f) => ({ ...f, ptwStatus: null })),
      });
    }
    if (filters.pendingStage) {
      chips.push({
        key: 'stage',
        label: `Pending Stage: ${filters.pendingStage}`,
        onClear: () => setFilters((f) => ({ ...f, pendingStage: null })),
      });
    }
    if (filters.auditFinding) {
      chips.push({
        key: 'finding',
        label: `Audit Finding: ${filters.auditFinding}`,
        onClear: () => setFilters((f) => ({ ...f, auditFinding: null })),
      });
    }
    if (filters.auditStatus) {
      chips.push({
        key: 'auditStatus',
        label: `Audit Status: ${filters.auditStatus}`,
        onClear: () => setFilters((f) => ({ ...f, auditStatus: null })),
      });
    }
    if (filters.severity) {
      chips.push({
        key: 'sev',
        label: `Risk: ${filters.severity}`,
        onClear: () => setFilters((f) => ({ ...f, severity: null })),
      });
    }
    if (filters.selectedDate) {
      chips.push({
        key: 'date',
        label: `Date: ${filters.selectedDate}`,
        onClear: () => setFilters((f) => ({ ...f, selectedDate: null })),
      });
    }
    if (filters.dateFrom || filters.dateTo) {
      chips.push({
        key: 'range',
        label: `Range: ${filters.dateFrom || '…'} → ${filters.dateTo || '…'}`,
        onClear: () => setFilters((f) => ({ ...f, dateFrom: '', dateTo: '' })),
      });
    }
    if (highRiskOnly) {
      chips.push({
        key: 'hr',
        label: L.highRiskOnly,
        onClear: () => setHighRiskOnly(false),
      });
    }
    return chips;
  }, [filters, highRiskOnly, L.highRiskOnly]);

  const clearAllFilters = () => {
    setFilters(EMPTY_FILTERS);
    setHighRiskOnly(false);
    setSearch('');
    setSelectedRecordIdx(null);
  };

  // Clamp selected drawer index when filters shrink the table
  useEffect(() => {
    if (selectedRecordIdx !== null && selectedRecordIdx >= filteredTableRows.length) {
      setSelectedRecordIdx(filteredTableRows.length > 0 ? filteredTableRows.length - 1 : null);
    }
  }, [filteredTableRows.length, selectedRecordIdx]);

  // Keyboard navigation (Escape / Left / Right) when detail drawer is open
  useEffect(() => {
    if (selectedRecordIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedRecordIdx(null);
      if (e.key === 'ArrowLeft') setSelectedRecordIdx((i) => (i !== null && i > 0 ? i - 1 : i));
      if (e.key === 'ArrowRight')
        setSelectedRecordIdx((i) => (i !== null && i < filteredTableRows.length - 1 ? i + 1 : i));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedRecordIdx, filteredTableRows.length]);

  const activeDetailRow =
    selectedRecordIdx !== null ? filteredTableRows[selectedRecordIdx] || null : null;

  const activeDetailId = useMemo(() => {
    if (!activeDetailRow) return '';
    return String(
      activeDetailRow.PTW_No ||
        activeDetailRow.Pending_ID ||
        activeDetailRow.Audit_ID ||
        activeDetailRow.soc_id ||
        ''
    );
  }, [activeDetailRow]);

  const handleCopyId = async () => {
    if (!activeDetailId) return;
    try {
      await navigator.clipboard.writeText(activeDetailId);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1600);
    } catch {
      // ignore clipboard restrictions
    }
  };

  if (loading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-12 text-center space-y-2">
        <RefreshCw className="w-6 h-6 text-[#0F2942] animate-spin mx-auto" />
        <p className="text-sm font-medium text-slate-700">{L.loading}</p>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-lg p-6 text-sm text-red-900 flex items-center justify-between gap-4">
        <span className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {error}
        </span>
        <button
          type="button"
          onClick={() => void fetchRealtime(true)}
          className="px-3 py-1.5 rounded-md bg-red-700 text-white text-xs font-semibold hover:bg-red-800"
        >
          {L.refreshNow}
        </button>
      </div>
    );
  }

  if (!data) return null;

  const { soc_live: soc, modules } = data;
  const maxCat = Math.max(1, ...soc.by_category.map((c) => c.total));
  const maxPtw = Math.max(1, ...modules.ptw.by_type.map((c) => c.count));
  const maxStage = Math.max(1, ...modules.soc_pending.by_stage.map((c) => c.count));
  const closurePct =
    soc.actions_total > 0 ? Math.round((soc.actions_closed / soc.actions_total) * 100) : 100;

  // Dynamic KPI numbers reflecting active cross-filters!
  const filteredSocCount = crossFiltered.soc.length;
  const filteredHighCrit = crossFiltered.soc.filter(
    (c) => c.severity === 'Critical' || c.severity === 'High'
  ).length;
  const filteredPtwActive = crossFiltered.ptw.filter(
    (r) => r.Status === 'Active' || r.Status === 'Pending Sign-off'
  ).length;
  const filteredAuditCompliantPct =
    crossFiltered.auditList.length > 0
      ? Number(
          (
            (crossFiltered.auditList.filter((r) => r.Finding_Type === 'Compliant').length /
              crossFiltered.auditList.length) *
            100
          ).toFixed(1)
        )
      : 0;

  // SVG Trend chart geometry
  const trend = soc.daily_trend;
  const maxTrendY = Math.max(4, ...trend.map((d) => d.total));
  const chartW = 540;
  const chartH = 160;
  const padX = 34;
  const padY = 18;
  const plotW = chartW - padX * 2;
  const plotH = chartH - padY * 2;
  const toPoint = (idx: number, val: number) => {
    const x = trend.length <= 1 ? padX + plotW / 2 : padX + (idx / (trend.length - 1)) * plotW;
    const y = padY + plotH - (val / maxTrendY) * plotH;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  };
  const totalLine = trend.map((d, i) => toPoint(i, d.total)).join(' ');
  const dayLine = trend.map((d, i) => toPoint(i, d.day)).join(' ');
  const nightLine = trend.map((d, i) => toPoint(i, d.night)).join(' ');
  const totalArea =
    trend.length > 0
      ? `${padX},${padY + plotH} ${totalLine} ${
          trend.length <= 1 ? padX + plotW / 2 : padX + plotW
        },${padY + plotH}`
      : '';

  // SVG Audit Donut geometry
  const auditTotal = Math.max(1, modules.audit_list.total);
  const donutRadius = 46;
  const donutCirc = 2 * Math.PI * donutRadius;
  const findingColors: Record<string, string> = {
    Compliant: '#10B981',
    Observation: '#3B82F6',
    'Minor Non-Conformance': '#F59E0B',
    'Major Non-Conformance': '#EF4444',
  };
  let cumulativeArc = 0;
  const donutSlices = modules.audit_list.by_finding.map((item) => {
    const frac = item.count / auditTotal;
    const len = frac * donutCirc;
    const offset = -cumulativeArc;
    cumulativeArc += len;
    return {
      ...item,
      pct: Math.round(frac * 100),
      len,
      offset,
      color: findingColors[item.label] || '#64748B',
    };
  });

  const isDetailOverdue = Boolean(
    activeDetailRow &&
      ((typeof activeDetailRow.Due_Date === 'string' &&
        activeDetailRow.Due_Date < todayIso &&
        activeDetailRow.Status !== 'Closed') ||
        activeDetailRow.Status === 'Overdue')
  );

  return (
    <div className="space-y-4">
      {/* Live Real-Time Control Ribbon */}
      <div className="bg-[#0C1D30] text-white rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold tracking-wide ${
              sseConnected || intervalSec > 0
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                : 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                sseConnected || intervalSec > 0 ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
              }`}
            />
            {sseConnected ? 'SSE LIVE PUSH' : intervalSec > 0 ? L.liveBadge : L.pausedBadge}
          </span>

          <span className="text-xs text-slate-300 inline-flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 text-amber-400" />
            {data.ops_storage === 'postgres'
              ? 'PostgreSQL Live (SOC · PTW · Audit)'
              : modules.sheets_source === 'google_sheets_live'
              ? L.sourceLive
              : L.sourceSynced}
          </span>

          <span className="hidden sm:inline text-xs font-mono text-slate-400">
            · {L.lastSync}: {lastTickTime || '—'} · DB {data.db_latency_ms}ms
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeUser.siteId === 'ALL' && (
            <select
              value={siteFilter}
              onChange={(e) => setSiteFilter(e.target.value as 'ALL' | 'MM-434' | 'RIG-BRAVO')}
              className="rounded-md bg-white/10 border border-white/15 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400"
            >
              <option value="ALL" className="text-slate-900">
                {L.allSites}
              </option>
              <option value="MM-434" className="text-slate-900">
                MM-434
              </option>
              <option value="RIG-BRAVO" className="text-slate-900">
                RIG-BRAVO
              </option>
            </select>
          )}

          {/* Auto-refresh interval pills */}
          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-md bg-white/10 border border-white/15 text-[11px]">
            {([5, 10, 30, 0] as const).map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => setIntervalSec(sec)}
                className={`px-2 py-1 rounded font-mono font-semibold transition-colors inline-flex items-center gap-1 ${
                  intervalSec === sec
                    ? 'bg-[#D95D18] text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {sec === 0 ? (
                  <>
                    <Pause className="w-3 h-3" />
                    Off
                  </>
                ) : (
                  <>
                    <Play className="w-2.5 h-2.5" />
                    {sec}s
                  </>
                )}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void fetchRealtime(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/12 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {L.refreshNow}
          </button>

          <a
            href={modules.spreadsheet_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            {L.openSheet}
          </a>
        </div>
      </div>

      {/* Power BI Slicer & Cross-Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* Date Range Slicer */}
            <div className="flex items-center gap-1.5 text-xs">
              <Calendar className="w-3.5 h-3.5 text-[#0F2942]" />
              <span className="font-semibold text-slate-700">{L.dateRange}:</span>
              <input
                type="date"
                value={filters.dateFrom}
                onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value, selectedDate: null }))}
                className="rounded border border-slate-300 px-2 py-1 text-[11px] font-mono text-slate-800 focus:border-[#0F2942] focus:outline-none"
              />
              <span className="text-slate-400">–</span>
              <input
                type="date"
                value={filters.dateTo}
                onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value, selectedDate: null }))}
                className="rounded border border-slate-300 px-2 py-1 text-[11px] font-mono text-slate-800 focus:border-[#0F2942] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const from7 = new Date(Date.now() + (7 * 60 - 7 * 24 * 60) * 60 * 1000)
                    .toISOString()
                    .slice(0, 10);
                  setFilters((f) => ({ ...f, dateFrom: from7, dateTo: todayIso, selectedDate: null }));
                }}
                className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[11px] font-medium text-slate-700"
              >
                {L.last7d}
              </button>
              {(filters.dateFrom || filters.dateTo || filters.selectedDate) && (
                <button
                  type="button"
                  onClick={() => setFilters((f) => ({ ...f, dateFrom: '', dateTo: '', selectedDate: null }))}
                  className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[11px] font-medium text-slate-600"
                >
                  {L.allDates}
                </button>
              )}
            </div>

            {/* Severity Slicer Dropdown */}
            <div className="flex items-center gap-1.5 text-xs">
              <Filter className="w-3.5 h-3.5 text-[#0F2942]" />
              <label htmlFor="severity-slicer-select" className="font-semibold text-slate-700">
                {L.severitySlicer}:
              </label>
              <select
                id="severity-slicer-select"
                value={filters.severity || ''}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, severity: e.target.value ? e.target.value : null }))
                }
                className={`rounded-md border px-2.5 py-1 text-xs font-semibold focus:border-[#0F2942] focus:outline-none cursor-pointer transition-colors ${
                  filters.severity
                    ? badgeClass(filters.severity)
                    : 'bg-white border-slate-300 text-slate-800 hover:border-slate-400'
                }`}
              >
                <option value="" className="bg-white text-slate-900">
                  {L.allSeverities}
                </option>
                <option value="Critical" className="bg-white text-red-800">
                  Critical
                </option>
                <option value="High" className="bg-white text-amber-800">
                  High
                </option>
                <option value="Medium" className="bg-white text-sky-900">
                  Medium
                </option>
                <option value="Low" className="bg-white text-emerald-800">
                  Low
                </option>
              </select>
            </div>

            {/* Shift Slicer Dropdown (placed right next to Severity) */}
            {onShiftChange && (
              <div className="flex items-center gap-1.5 text-xs">
                <Clock className="w-3.5 h-3.5 text-[#0F2942]" />
                <label htmlFor="shift-slicer-select" className="font-semibold text-slate-700">
                  {uiLang === 'th' ? 'กะ:' : uiLang === 'ja' ? 'シフト:' : 'Shift:'}
                </label>
                <select
                  id="shift-slicer-select"
                  value={shiftFilter}
                  onChange={(e) => onShiftChange(e.target.value as 'ALL' | 'Day' | 'Night')}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 hover:border-slate-400 focus:border-[#0F2942] focus:outline-none cursor-pointer"
                >
                  <option value="ALL">{t.pages.dashboard.shiftAll}</option>
                  <option value="Day">{t.pages.dashboard.shiftDay}</option>
                  <option value="Night">{t.pages.dashboard.shiftNight}</option>
                </select>
              </div>
            )}
          </div>

          {activeChips.length > 0 && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-red-50 hover:bg-red-100 border border-red-200 text-xs font-semibold text-red-700"
            >
              <RotateCcw className="w-3 h-3" />
              {L.clearAll} ({activeChips.length})
            </button>
          )}
        </div>

        {/* Active Cross-Filter Chips or Power BI Usage Hint */}
        {activeChips.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
            {activeChips.map((chip) => (
              <span
                key={chip.key}
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#0F2942] text-white text-[11px] font-medium"
              >
                <span>{chip.label}</span>
                <button
                  type="button"
                  onClick={chip.onClear}
                  className="hover:text-amber-300"
                  aria-label={`Remove ${chip.label}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 pt-1 border-t border-slate-100">
            <MousePointerClick className="w-3.5 h-3.5 text-[#D95D18] shrink-0" />
            <span>{L.powerBiHint}</span>
          </div>
        )}
      </div>

      {/* Row 1: 6 Clickable Executive Real-Time KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <button
          type="button"
          onClick={() => setFeedTab('soc_live')}
          className={`text-left bg-white border rounded-lg p-4 border-t-4 border-t-[#0F2942] transition-all hover:shadow-sm ${
            feedTab === 'soc_live' ? 'ring-2 ring-[#0F2942]/30 border-[#0F2942]' : 'border-slate-200'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {L.kpiApprovedSoc}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#0F2942]">
            {filteredSocCount}
            {filteredSocCount !== soc.approved_cards && (
              <span className="text-xs font-normal text-slate-400"> / {soc.approved_cards}</span>
            )}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono">
            Day {soc.day_cards} · Night {soc.night_cards}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setHighRiskOnly((prev) => !prev)}
          className={`text-left bg-white border rounded-lg p-4 border-t-4 border-t-red-600 transition-all hover:shadow-sm ${
            highRiskOnly ? 'ring-2 ring-red-400 border-red-400 bg-red-50/40' : 'border-slate-200'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wide text-red-700">
            {L.kpiHighCrit}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-red-700">
            {filteredHighCrit}
          </div>
          <div className="mt-1 text-[11px] text-red-700/80 font-mono">
            Crit {soc.critical} · High {soc.high}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFeedTab('ptw')}
          className={`text-left bg-white border rounded-lg p-4 border-t-4 border-t-blue-600 transition-all hover:shadow-sm ${
            feedTab === 'ptw' ? 'ring-2 ring-blue-500/30 border-blue-500' : 'border-slate-200'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wide text-blue-800 flex items-center justify-between">
            <span>{L.kpiPtw}</span>
            <Wrench className="w-3.5 h-3.5 text-blue-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {filteredPtwActive}{' '}
            <span className="text-xs font-normal text-slate-400">/ {crossFiltered.ptw.length}</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-600 font-mono">
            Hot/CS {modules.ptw.high_risk_permits} · SIMOPS {modules.ptw.simops_hold}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFeedTab('soc_pending')}
          className={`text-left bg-white border rounded-lg p-4 border-t-4 border-t-amber-500 transition-all hover:shadow-sm ${
            feedTab === 'soc_pending' ? 'ring-2 ring-amber-500/30 border-amber-500' : 'border-slate-200'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-800 flex items-center justify-between">
            <span>{L.kpiPending}</span>
            <Clock className="w-3.5 h-3.5 text-amber-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-amber-700">
            {crossFiltered.socPending.length}
          </div>
          <div className="mt-1 text-[11px] text-red-700 font-mono font-medium">
            High+Crit {modules.soc_pending.high_critical} · Overdue {modules.soc_pending.overdue}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFeedTab('audit_list')}
          className={`text-left bg-white border rounded-lg p-4 border-t-4 border-t-teal-600 transition-all hover:shadow-sm ${
            feedTab === 'audit_list' ? 'ring-2 ring-teal-500/30 border-teal-500' : 'border-slate-200'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wide text-teal-800 flex items-center justify-between">
            <span>{L.kpiAudit}</span>
            <FileCheck2 className="w-3.5 h-3.5 text-teal-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {filteredAuditCompliantPct}%
          </div>
          <div className="mt-1 text-[11px] text-slate-600 font-mono">
            Rows {crossFiltered.auditList.length} · Major NC {modules.audit_list.major_nc}
          </div>
        </button>

        <div className="bg-white border border-slate-200 rounded-lg p-4 border-t-4 border-t-emerald-600">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800 flex items-center justify-between">
            <span>{L.kpiClosure}</span>
            <Activity className="w-3.5 h-3.5 text-emerald-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-emerald-700">
            {closurePct}%
          </div>
          <div className="mt-1 text-[11px] text-slate-600 font-mono">
            Open {soc.actions_open} · Q:{soc.worker_queue.queued ?? 0}
          </div>
        </div>
      </div>

      {/* Row 2: 3 Cross-Filtering Visual Analytics Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Chart 1: Clickable SOC Category Pareto */}
        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#0F2942]">
              {L.chartSocPareto}
            </h3>
            <span className="text-[11px] font-mono text-slate-400">n={soc.approved_cards}</span>
          </div>
          <div className="space-y-1.5">
            {soc.by_category.map((cat) => {
              const isSelected = filters.category === cat.label;
              const isDimmed = Boolean(filters.category && !isSelected);
              return (
                <button
                  key={cat.label}
                  type="button"
                  onClick={() => {
                    setFilters((f) => ({ ...f, category: isSelected ? null : cat.label }));
                    if (!isSelected && feedTab !== 'soc_pending') setFeedTab('soc_live');
                  }}
                  className={`w-full text-left p-1.5 rounded-md transition-all ${
                    isSelected
                      ? 'bg-[#0F2942]/8 ring-1 ring-[#0F2942]'
                      : isDimmed
                      ? 'opacity-40 hover:opacity-80'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-slate-800 font-medium truncate pr-2">{cat.label}</span>
                    <span className="font-mono text-[11px] tabular-nums text-slate-700 shrink-0">
                      {cat.total}{' '}
                      {cat.high_crit > 0 && (
                        <span className="text-[#D95D18] font-semibold">({cat.high_crit} H/C)</span>
                      )}
                    </span>
                  </div>
                  <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#0F2942] transition-all duration-300"
                      style={{ width: `${Math.max(4, (cat.total / maxCat) * 100)}%` }}
                    />
                  </div>
                  {cat.high_crit > 0 && (
                    <div className="h-1 mt-0.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#D95D18] transition-all duration-300"
                        style={{ width: `${Math.max(4, (cat.high_crit / maxCat) * 100)}%` }}
                      />
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* Chart 2: Clickable PTW Permits by Work Type + Status Pills */}
        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#0F2942]">
              {L.chartPtwTypes}
            </h3>
            <span className="text-[11px] font-mono text-blue-700 font-semibold">
              {modules.ptw.closure_pct}% Closed
            </span>
          </div>
          <div className="space-y-1.5">
            {modules.ptw.by_type.map((item) => {
              const isHighRiskType =
                item.label === 'Hot Work' || item.label === 'Confined Space';
              const isSelected = filters.ptwType === item.label;
              const isDimmed = Boolean(filters.ptwType && !isSelected);
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    setFilters((f) => ({ ...f, ptwType: isSelected ? null : item.label }));
                    setFeedTab('ptw');
                  }}
                  className={`w-full text-left p-1.5 rounded-md transition-all ${
                    isSelected
                      ? 'bg-blue-50 ring-1 ring-blue-600'
                      : isDimmed
                      ? 'opacity-40 hover:opacity-80'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-slate-800 font-medium truncate pr-2">{item.label}</span>
                    <span className="font-mono text-[11px] tabular-nums font-semibold text-slate-800">
                      {item.count}
                    </span>
                  </div>
                  <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        isHighRiskType ? 'bg-[#D95D18]' : 'bg-blue-600'
                      }`}
                      style={{ width: `${Math.max(5, (item.count / maxPtw) * 100)}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
          <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-1.5">
            {modules.ptw.by_status.map((st) => {
              const active = filters.ptwStatus === st.label;
              return (
                <button
                  key={st.label}
                  type="button"
                  onClick={() => {
                    setFilters((f) => ({ ...f, ptwStatus: active ? null : st.label }));
                    setFeedTab('ptw');
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition-all ${
                    active
                      ? 'ring-2 ring-[#0F2942] scale-[1.03] ' + badgeClass(st.label)
                      : badgeClass(st.label) + ' hover:opacity-85'
                  }`}
                >
                  {st.label}: <strong className="font-mono">{st.count}</strong>
                </button>
              );
            })}
          </div>
        </section>

        {/* Chart 3: Clickable Audit Compliance Donut */}
        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#0F2942]">
              {L.chartAuditCompliance}
            </h3>
            <span className="text-[11px] font-mono text-teal-700 font-semibold">
              n={modules.audit_list.total}
            </span>
          </div>

          <div className="flex items-center gap-4">
            <svg viewBox="0 0 120 120" className="w-28 h-28 shrink-0">
              <circle cx="60" cy="60" r={donutRadius} fill="none" stroke="#F1F5F9" strokeWidth="14" />
              {donutSlices.map((s) => {
                const isSelected = filters.auditFinding === s.label;
                const isDimmed = Boolean(filters.auditFinding && !isSelected);
                return (
                  <circle
                    key={s.label}
                    cx="60"
                    cy="60"
                    r={donutRadius}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={isSelected ? '18' : '14'}
                    strokeDasharray={`${s.len} ${donutCirc}`}
                    strokeDashoffset={s.offset}
                    transform="rotate(-90 60 60)"
                    opacity={isDimmed ? 0.3 : 1}
                    className="cursor-pointer transition-all"
                    onClick={() => {
                      setFilters((f) => ({ ...f, auditFinding: isSelected ? null : s.label }));
                      setFeedTab('audit_list');
                    }}
                  >
                    <title>{`${s.label}: ${s.count} (${s.pct}%)`}</title>
                  </circle>
                );
              })}
              <text
                x="60"
                y="57"
                textAnchor="middle"
                className="fill-[#0F2942] font-mono font-bold text-[15px]"
              >
                {modules.audit_list.closure_pct}%
              </text>
              <text x="60" y="71" textAnchor="middle" className="fill-slate-500 text-[9px]">
                Closed
              </text>
            </svg>

            <div className="flex-1 space-y-1.5 min-w-0">
              {donutSlices.map((s) => {
                const isSelected = filters.auditFinding === s.label;
                const isDimmed = Boolean(filters.auditFinding && !isSelected);
                return (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => {
                      setFilters((f) => ({ ...f, auditFinding: isSelected ? null : s.label }));
                      setFeedTab('audit_list');
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded text-xs transition-all ${
                      isSelected
                        ? 'bg-slate-100 ring-1 ring-[#0F2942] font-semibold'
                        : isDimmed
                        ? 'opacity-40 hover:opacity-80'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: s.color }}
                      />
                      <span className="text-slate-700 truncate">{s.label}</span>
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-slate-900 shrink-0">
                      {s.count} ({s.pct}%)
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-1.5">
            {modules.audit_list.by_status.map((st) => {
              const active = filters.auditStatus === st.label;
              return (
                <button
                  key={st.label}
                  type="button"
                  onClick={() => {
                    setFilters((f) => ({ ...f, auditStatus: active ? null : st.label }));
                    setFeedTab('audit_list');
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition-all ${
                    active
                      ? 'ring-2 ring-[#0F2942] scale-[1.03] ' + badgeClass(st.label)
                      : badgeClass(st.label) + ' hover:opacity-85'
                  }`}
                >
                  {st.label}: <strong className="font-mono">{st.count}</strong>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Row 3: Clickable Daily SOC Trend Line Chart + Clickable SOC Pending Stages */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#0F2942]">
              {L.chartDailyTrend}
            </h3>
            <div className="flex items-center gap-3 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-0.5 bg-[#0F2942] inline-block" /> Total
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-0.5 bg-[#D95D18] inline-block" /> Day
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-0.5 bg-teal-600 inline-block" /> Night
              </span>
            </div>
          </div>

          <div className="w-full overflow-x-auto">
            <svg viewBox={`0 0 ${chartW} ${chartH + 26}`} className="w-full min-w-[420px] h-52">
              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const y = padY + plotH - t * plotH;
                const val = Math.round(t * maxTrendY);
                return (
                  <g key={t}>
                    <line x1={padX} y1={y} x2={chartW - padX} y2={y} stroke="#E2E8F0" strokeDasharray="3 3" />
                    <text x={padX - 8} y={y + 3} textAnchor="end" className="fill-slate-400 font-mono text-[9px]">
                      {val}
                    </text>
                  </g>
                );
              })}
              {totalArea && <polygon points={totalArea} fill="#0F2942" fillOpacity="0.07" />}
              {totalLine && <polyline points={totalLine} fill="none" stroke="#0F2942" strokeWidth="2.5" />}
              {dayLine && <polyline points={dayLine} fill="none" stroke="#D95D18" strokeWidth="1.8" />}
              {nightLine && <polyline points={nightLine} fill="none" stroke="#0D9488" strokeWidth="1.8" />}
              {trend.map((d, i) => {
                const [cx, cy] = toPoint(i, d.total).split(',');
                const isSelected = filters.selectedDate === d.date;
                return (
                  <g
                    key={d.date}
                    className="cursor-pointer"
                    onClick={() =>
                      setFilters((f) => ({
                        ...f,
                        selectedDate: isSelected ? null : d.date,
                        dateFrom: '',
                        dateTo: '',
                      }))
                    }
                  >
                    {isSelected && (
                      <line
                        x1={cx}
                        y1={padY}
                        x2={cx}
                        y2={padY + plotH}
                        stroke="#D95D18"
                        strokeWidth="1.5"
                        strokeDasharray="2 2"
                      />
                    )}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isSelected ? '6.5' : '4.5'}
                      fill={isSelected ? '#D95D18' : '#0F2942'}
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                    />
                    <text
                      x={cx}
                      y={Number(cy) - 9}
                      textAnchor="middle"
                      className={`font-mono font-bold text-[10px] ${
                        isSelected ? 'fill-[#D95D18]' : 'fill-[#0F2942]'
                      }`}
                    >
                      {d.total}
                    </text>
                    <text
                      x={cx}
                      y={chartH + 14}
                      textAnchor="middle"
                      className={`font-mono text-[10px] ${
                        isSelected ? 'fill-[#D95D18] font-bold' : 'fill-slate-500'
                      }`}
                    >
                      {d.date.slice(5)}
                    </text>
                    <title>{`${d.date}: Total ${d.total} (Day ${d.day}, Night ${d.night}) — click to filter`}</title>
                  </g>
                );
              })}
            </svg>
          </div>
        </section>

        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#0F2942]">
              {L.chartPendingStages}
            </h3>
            <span className="text-[11px] font-mono text-amber-700 font-semibold">
              Overdue {modules.soc_pending.overdue}
            </span>
          </div>
          <div className="space-y-1.5">
            {modules.soc_pending.by_stage.map((st) => {
              const isSelected = filters.pendingStage === st.label;
              const isDimmed = Boolean(filters.pendingStage && !isSelected);
              return (
                <button
                  key={st.label}
                  type="button"
                  onClick={() => {
                    setFilters((f) => ({ ...f, pendingStage: isSelected ? null : st.label }));
                    setFeedTab('soc_pending');
                  }}
                  className={`w-full text-left p-1.5 rounded-md transition-all ${
                    isSelected
                      ? 'bg-amber-50 ring-1 ring-amber-500'
                      : isDimmed
                      ? 'opacity-40 hover:opacity-80'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-mono text-slate-700">{st.label}</span>
                    <span className="font-mono text-[11px] font-semibold text-slate-900">
                      {st.count}
                    </span>
                  </div>
                  <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-500 rounded-full transition-all duration-300"
                      style={{ width: `${Math.max(5, (st.count / maxStage) * 100)}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
          <div className="pt-2 border-t border-slate-100 grid grid-cols-4 gap-2 text-center">
            {['Critical', 'High', 'Medium', 'Low'].map((sev) => {
              const found = modules.soc_pending.by_severity.find((x) => x.label === sev)?.count || 0;
              const active = filters.severity === sev;
              return (
                <button
                  key={sev}
                  type="button"
                  onClick={() => {
                    setFilters((f) => ({ ...f, severity: active ? null : sev }));
                    setFeedTab('soc_pending');
                  }}
                  className={`rounded-md border px-2 py-1.5 transition-all ${badgeClass(sev)} ${
                    active ? 'ring-2 ring-[#0F2942] scale-[1.03]' : 'hover:opacity-85'
                  }`}
                >
                  <div className="text-[10px] font-semibold">{sev}</div>
                  <div className="font-mono text-sm font-bold">{found}</div>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Row 4: Power BI Interactive Drill-Down Explorer */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-[#0F2942]" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">{L.drilldownTitle}</h3>
              <p className="text-[11px] text-slate-500">{L.clickRowHint}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
              {(
                [
                  { id: 'ptw', label: `PTW (${crossFiltered.ptw.length})` },
                  { id: 'soc_pending', label: `SOC Pending (${crossFiltered.socPending.length})` },
                  { id: 'audit_list', label: `Audit List (${crossFiltered.auditList.length})` },
                  { id: 'soc_live', label: `SOC Live (${crossFiltered.soc.length})` },
                ] as const
              ).map((tb) => (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => {
                    setFeedTab(tb.id);
                    setSelectedRecordIdx(null);
                  }}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                    feedTab === tb.id
                      ? 'bg-white text-[#0F2942] shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tb.label}
                </button>
              ))}
            </div>

            {canCreatePtw && (
              <button
                type="button"
                onClick={() => setCreateModal('ptw')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                PTW
              </button>
            )}
            {canManageOps && (
              <button
                type="button"
                onClick={() => setCreateModal('audit')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Audit
              </button>
            )}
            <button
              type="button"
              disabled={filteredTableRows.length === 0}
              onClick={() =>
                downloadRowsCsv(`smart_soc_${feedTab}_${todayIso}.csv`, filteredTableRows)
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5 text-[#0F2942]" />
              {L.exportCsv}
            </button>
          </div>
        </div>

        {crudNotice && (
          <div
            className={`px-5 py-2.5 text-xs border-b flex items-center justify-between gap-2 ${
              crudNotice.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <span>{crudNotice.text}</span>
            <button type="button" onClick={() => setCrudNotice(null)} className="hover:underline">
              ×
            </button>
          </div>
        )}

        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={L.searchPlaceholder}
              className="w-full pl-8 pr-3 py-1.5 rounded-md border border-slate-300 bg-white text-xs text-slate-900 focus:border-[#0F2942] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-4">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={highRiskOnly}
                onChange={(e) => setHighRiskOnly(e.target.checked)}
                className="rounded border-slate-300"
              />
              <ShieldAlert className="w-3.5 h-3.5 text-red-600" />
              <span>{L.highRiskOnly}</span>
            </label>
            <span className="text-xs font-mono text-slate-500">
              {L.showing} {Math.min(filteredTableRows.length, 100)} {L.of} {filteredTableRows.length}{' '}
              {L.rowsUnit}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[440px] overflow-y-auto">
          {feedTab === 'ptw' && (
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-100 text-slate-600 sticky top-0 z-10">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">PTW No</th>
                  <th className="px-4 py-2.5 font-semibold">Date / Shift</th>
                  <th className="px-4 py-2.5 font-semibold">Site / Loc</th>
                  <th className="px-4 py-2.5 font-semibold">Permit Type</th>
                  <th className="px-4 py-2.5 font-semibold">Work Description</th>
                  <th className="px-4 py-2.5 font-semibold">SIMOPS / LOTO</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(filteredTableRows as Array<Record<string, string>>).slice(0, 100).map((r, idx) => (
                  <tr
                    key={r.PTW_No}
                    onClick={() => setSelectedRecordIdx(idx)}
                    className={`cursor-pointer transition-colors ${
                      selectedRecordIdx === idx ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-4 py-2 font-mono font-semibold text-[#0F2942] whitespace-nowrap">
                      {r.PTW_No}
                    </td>
                    <td className="px-4 py-2 font-mono text-slate-600 whitespace-nowrap">
                      {r.Issue_Date} · {r.Shift}
                    </td>
                    <td className="px-4 py-2 font-mono text-slate-600 whitespace-nowrap">
                      {r.Site_ID} · {r.Location_ID}
                    </td>
                    <td className="px-4 py-2 font-medium text-slate-900 whitespace-nowrap">
                      {r.Permit_Type}
                    </td>
                    <td className="px-4 py-2 text-slate-700 max-w-xs truncate">
                      {r.Work_Description}
                    </td>
                    <td className="px-4 py-2 text-slate-600 whitespace-nowrap">
                      {r.SIMOPS_Conflict} · {r.Isolation_LOTO}
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${badgeClass(r.Status)}`}>
                        {r.Status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {feedTab === 'soc_pending' && (
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-100 text-slate-600 sticky top-0 z-10">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Pending / SOC ID</th>
                  <th className="px-4 py-2.5 font-semibold">Date / Shift</th>
                  <th className="px-4 py-2.5 font-semibold">Category</th>
                  <th className="px-4 py-2.5 font-semibold">Severity</th>
                  <th className="px-4 py-2.5 font-semibold">Stage</th>
                  <th className="px-4 py-2.5 font-semibold">Observation Summary</th>
                  <th className="px-4 py-2.5 font-semibold">Assigned / Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(filteredTableRows as Array<Record<string, string>>).slice(0, 100).map((r, idx) => (
                  <tr
                    key={r.Pending_ID}
                    onClick={() => setSelectedRecordIdx(idx)}
                    className={`cursor-pointer transition-colors ${
                      selectedRecordIdx === idx ? 'bg-amber-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-4 py-2 font-mono font-semibold text-[#0F2942] whitespace-nowrap">
                      {r.Pending_ID}
                      <div className="text-[10px] font-normal text-slate-500">{r.SOC_ID}</div>
                    </td>
                    <td className="px-4 py-2 font-mono text-slate-600 whitespace-nowrap">
                      {r.Report_Date} · {r.Shift}
                    </td>
                    <td className="px-4 py-2 text-slate-800 whitespace-nowrap">{r.Category}</td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${badgeClass(r.Severity)}`}>
                        {r.Severity}
                      </span>
                    </td>
                    <td className="px-4 py-2 font-mono whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded border text-[11px] ${badgeClass(r.Pending_Stage)}`}>
                        {r.Pending_Stage}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-slate-700 max-w-xs truncate">
                      {r.Observation_Summary}
                    </td>
                    <td className="px-4 py-2 text-slate-600 whitespace-nowrap">
                      <div>{r.Assigned_To}</div>
                      <div className="font-mono text-[10px] text-red-700">Due: {r.Due_Date}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {feedTab === 'audit_list' && (
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-100 text-slate-600 sticky top-0 z-10">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Audit ID</th>
                  <th className="px-4 py-2.5 font-semibold">Date / Zone</th>
                  <th className="px-4 py-2.5 font-semibold">Audit Type</th>
                  <th className="px-4 py-2.5 font-semibold">Finding Type</th>
                  <th className="px-4 py-2.5 font-semibold">Description</th>
                  <th className="px-4 py-2.5 font-semibold">Risk</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(filteredTableRows as Array<Record<string, string>>).slice(0, 100).map((r, idx) => (
                  <tr
                    key={r.Audit_ID}
                    onClick={() => setSelectedRecordIdx(idx)}
                    className={`cursor-pointer transition-colors ${
                      selectedRecordIdx === idx ? 'bg-teal-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-4 py-2 font-mono font-semibold text-[#0F2942] whitespace-nowrap">
                      {r.Audit_ID}
                    </td>
                    <td className="px-4 py-2 text-slate-600 whitespace-nowrap">
                      <span className="font-mono">{r.Audit_Date}</span> · {r.Area_Zone}
                    </td>
                    <td className="px-4 py-2 font-medium text-slate-900 whitespace-nowrap">
                      {r.Audit_Type}
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${badgeClass(r.Finding_Type)}`}>
                        {r.Finding_Type}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-slate-700 max-w-xs truncate">
                      {r.Finding_Description}
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${badgeClass(r.Risk_Rating)}`}>
                        {r.Risk_Rating}
                      </span>
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${badgeClass(r.Status)}`}>
                        {r.Status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {feedTab === 'soc_live' && (
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-100 text-slate-600 sticky top-0 z-10">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">SOC ID</th>
                  <th className="px-4 py-2.5 font-semibold">Date / Shift</th>
                  <th className="px-4 py-2.5 font-semibold">Site / Loc</th>
                  <th className="px-4 py-2.5 font-semibold">Category</th>
                  <th className="px-4 py-2.5 font-semibold">Severity</th>
                  <th className="px-4 py-2.5 font-semibold">Approved Observation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(filteredTableRows as unknown as SocLiveCardRow[]).slice(0, 100).map((r, idx) => (
                  <tr
                    key={r.soc_id}
                    onClick={() => setSelectedRecordIdx(idx)}
                    className={`cursor-pointer transition-colors ${
                      selectedRecordIdx === idx ? 'bg-slate-100' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-4 py-2 font-mono font-semibold text-[#0F2942] whitespace-nowrap">
                      {r.soc_id}
                    </td>
                    <td className="px-4 py-2 font-mono text-slate-600 whitespace-nowrap">
                      {r.report_date} · {r.shift}
                    </td>
                    <td className="px-4 py-2 font-mono text-slate-600 whitespace-nowrap">
                      {r.site_id} · {r.location_id}
                    </td>
                    <td className="px-4 py-2 text-slate-800 whitespace-nowrap">{r.category}</td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${badgeClass(r.severity)}`}>
                        {r.severity}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-slate-700 max-w-md truncate">
                      {r.summary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {filteredTableRows.length === 0 && (
            <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              No matching records found.
            </div>
          )}
        </div>
      </section>

      {/* Slide-Over Record Detail Inspector Drawer (Power BI Drill-Through) */}
      {activeDetailRow && selectedRecordIdx !== null && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[1px]">
          <button
            type="button"
            aria-label="Close backdrop"
            className="flex-1 cursor-default"
            onClick={() => setSelectedRecordIdx(null)}
          />
          <aside className="w-full max-w-lg bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
            {/* Drawer Header */}
            <div className="bg-[#0C1D30] text-white px-5 py-4 flex items-start justify-between gap-3 shrink-0">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 text-[11px] text-amber-300 font-semibold uppercase tracking-wide">
                  <span>{L.detailTitle}</span>
                  <span className="font-mono text-slate-400">
                    ({selectedRecordIdx + 1} / {filteredTableRows.length})
                  </span>
                </div>
                <div className="font-mono text-lg font-bold text-white truncate">
                  {activeDetailId}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRecordIdx(null)}
                className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10"
                aria-label="Close inspector"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {isDetailOverdue && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-900 flex items-center gap-2 font-medium">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{L.overdueAlert}</span>
                </div>
              )}

              {/* Primary Description Box */}
              {Boolean(
                activeDetailRow.Work_Description ||
                  activeDetailRow.Observation_Summary ||
                  activeDetailRow.Finding_Description ||
                  activeDetailRow.summary
              ) && (
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Description / Observation
                  </div>
                  <p className="text-sm text-slate-900 leading-relaxed">
                    {String(
                      activeDetailRow.Work_Description ||
                        activeDetailRow.Observation_Summary ||
                        activeDetailRow.Finding_Description ||
                        activeDetailRow.summary
                    )}
                  </p>
                </div>
              )}

              {/* Quick Inline PostgreSQL Status Transition (PTW / Audit) */}
              {canManageOps && (feedTab === 'ptw' || feedTab === 'audit_list') && activeDetailId && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                    Update Live Status (PostgreSQL + SSE Push)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(feedTab === 'ptw'
                      ? ['Approved', 'Active', 'Suspended', 'Closed']
                      : ['Open', 'In Progress', 'Pending Verify', 'Closed']
                    ).map((nextSt) => {
                      const isCurrent = String(activeDetailRow.Status || '') === nextSt;
                      return (
                        <button
                          key={nextSt}
                          type="button"
                          disabled={crudBusy || isCurrent}
                          onClick={() =>
                            void handleUpdateRecordStatus(
                              feedTab === 'ptw' ? 'ptw' : 'audit',
                              activeDetailId,
                              nextSt
                            )
                          }
                          className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-all disabled:opacity-45 ${
                            isCurrent
                              ? 'bg-[#0F2942] text-white border-[#0F2942]'
                              : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          {nextSt}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Structured Key-Value Metadata Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {Object.entries(activeDetailRow)
                  .filter(
                    ([k]) =>
                      ![
                        'Work_Description',
                        'Observation_Summary',
                        'Finding_Description',
                        'summary',
                      ].includes(k)
                  )
                  .map(([key, value]) => {
                    const strVal = String(value ?? '—') || '—';
                    const isBadgeField = /status|severity|risk|finding|stage|simops/i.test(key);
                    return (
                      <div
                        key={key}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 space-y-1"
                      >
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                          {key.replace(/_/g, ' ')}
                        </div>
                        <div className="text-xs font-medium text-slate-900 break-words">
                          {isBadgeField ? (
                            <span
                              className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${badgeClass(
                                strVal
                              )}`}
                            >
                              {strVal}
                            </span>
                          ) : (
                            <span className={/id|date|no|ref/i.test(key) ? 'font-mono' : ''}>
                              {strVal}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>

            {/* Drawer Footer Controls */}
            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={selectedRecordIdx <= 0}
                  onClick={() => setSelectedRecordIdx((i) => (i !== null && i > 0 ? i - 1 : i))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  {L.prevRecord}
                </button>
                <button
                  type="button"
                  disabled={selectedRecordIdx >= filteredTableRows.length - 1}
                  onClick={() =>
                    setSelectedRecordIdx((i) =>
                      i !== null && i < filteredTableRows.length - 1 ? i + 1 : i
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                >
                  {L.nextRecord}
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyId()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100"
                >
                  {copiedId ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      {L.copied}
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      {L.copyId}
                    </>
                  )}
                </button>

                {feedTab === 'soc_live' && activeDetailId && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCardId(activeDetailId);
                      setSelectedRecordIdx(null);
                      setRoute('/admin/review');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0F2942] text-white text-xs font-semibold hover:bg-[#163858]"
                  >
                    <span>{L.openInReview}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* P2 Create PTW / Audit Modal */}
      {createModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="bg-[#0C1D30] text-white px-5 py-3.5 flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {createModal === 'ptw' ? 'New Permit to Work (PTW)' : 'New SSHE Audit Finding'}
              </h3>
              <button
                type="button"
                onClick={() => setCreateModal(null)}
                className="p-1 text-slate-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {createModal === 'ptw' ? (
              <form onSubmit={handleCreatePtw} className="p-5 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Permit Type</label>
                    <select
                      value={ptwForm.permit_type}
                      onChange={(e) => setPtwForm((f) => ({ ...f, permit_type: e.target.value }))}
                      className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                    >
                      {[
                        'Cold Work',
                        'Hot Work',
                        'Working at Height',
                        'Lifting Operations',
                        'Electrical / LOTO',
                        'Confined Space',
                        'Pressure Testing',
                      ].map((pt) => (
                        <option key={pt} value={pt}>
                          {pt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Shift</label>
                    <select
                      value={ptwForm.shift}
                      onChange={(e) => setPtwForm((f) => ({ ...f, shift: e.target.value }))}
                      className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                    >
                      <option value="Day">Day</option>
                      <option value="Night">Night</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Site ID</label>
                    <select
                      value={ptwForm.site_id}
                      onChange={(e) => setPtwForm((f) => ({ ...f, site_id: e.target.value }))}
                      className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                    >
                      <option value="MM-434">MM-434</option>
                      <option value="RIG-BRAVO">RIG-BRAVO</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Location ID</label>
                    <input
                      type="text"
                      required
                      value={ptwForm.location_id}
                      onChange={(e) => setPtwForm((f) => ({ ...f, location_id: e.target.value }))}
                      className="w-full rounded-md border border-slate-300 px-2.5 py-2 font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Work Description</label>
                  <textarea
                    required
                    rows={3}
                    value={ptwForm.work_description}
                    onChange={(e) => setPtwForm((f) => ({ ...f, work_description: e.target.value }))}
                    placeholder="Describe scope of work and barriers..."
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                  />
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Performing Auth.</label>
                    <input
                      type="text"
                      required
                      value={ptwForm.performing_authority}
                      onChange={(e) =>
                        setPtwForm((f) => ({ ...f, performing_authority: e.target.value }))
                      }
                      className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">SIMOPS</label>
                    <select
                      value={ptwForm.simops_conflict}
                      onChange={(e) => setPtwForm((f) => ({ ...f, simops_conflict: e.target.value }))}
                      className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                    >
                      <option value="No">No</option>
                      <option value="Checked / Mitigated">Checked / Mitigated</option>
                      <option value="Hold - Review">Hold - Review</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Isolation / LOTO</label>
                    <select
                      value={ptwForm.isolation_loto}
                      onChange={(e) => setPtwForm((f) => ({ ...f, isolation_loto: e.target.value }))}
                      className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                    >
                      <option value="Not Required">Not Required</option>
                      <option value="Required & Verified">Required & Verified</option>
                      <option value="Pending Verification">Pending Verification</option>
                    </select>
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setCreateModal(null)}
                    className="px-3.5 py-2 rounded-md border border-slate-300 text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={crudBusy}
                    className="px-4 py-2 rounded-md bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-50"
                  >
                    {crudBusy ? 'Saving...' : 'Create PTW'}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleCreateAudit} className="p-5 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Audit Type</label>
                    <input
                      type="text"
                      required
                      value={auditForm.audit_type}
                      onChange={(e) => setAuditForm((f) => ({ ...f, audit_type: e.target.value }))}
                      className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Area / Zone</label>
                    <input
                      type="text"
                      required
                      value={auditForm.area_zone}
                      onChange={(e) => setAuditForm((f) => ({ ...f, area_zone: e.target.value }))}
                      className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Finding Type</label>
                    <select
                      value={auditForm.finding_type}
                      onChange={(e) => setAuditForm((f) => ({ ...f, finding_type: e.target.value }))}
                      className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                    >
                      <option value="Compliant">Compliant</option>
                      <option value="Observation">Observation</option>
                      <option value="Minor Non-Conformance">Minor Non-Conformance</option>
                      <option value="Major Non-Conformance">Major Non-Conformance</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Risk Rating</label>
                    <select
                      value={auditForm.risk_rating}
                      onChange={(e) => setAuditForm((f) => ({ ...f, risk_rating: e.target.value }))}
                      className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                    >
                      <option value="Low">Low</option>
                      <option value="Medium">Medium</option>
                      <option value="High">High</option>
                      <option value="Critical">Critical</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Action Owner</label>
                    <input
                      type="text"
                      required
                      value={auditForm.action_owner}
                      onChange={(e) => setAuditForm((f) => ({ ...f, action_owner: e.target.value }))}
                      className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Finding Description</label>
                  <textarea
                    required
                    rows={3}
                    value={auditForm.finding_description}
                    onChange={(e) =>
                      setAuditForm((f) => ({ ...f, finding_description: e.target.value }))
                    }
                    placeholder="Record objective audit evidence..."
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setCreateModal(null)}
                    className="px-3.5 py-2 rounded-md border border-slate-300 text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={crudBusy}
                    className="px-4 py-2 rounded-md bg-teal-600 text-white font-semibold hover:bg-teal-700 disabled:opacity-50"
                  >
                    {crudBusy ? 'Saving...' : 'Create Audit'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
