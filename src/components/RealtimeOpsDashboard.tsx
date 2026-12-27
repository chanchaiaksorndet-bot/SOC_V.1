import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  ExternalLink,
  FileCheck2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { useSocStore } from '../context/SocStore';
import { apiUrl, getApiHeaders } from '../lib/api';
import { useUiLanguage, type UiLanguage } from '../lib/i18n';

interface LabelCount {
  label: string;
  count: number;
}

interface RealtimePayload {
  server_time: string;
  db_latency_ms: number;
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
    recent_cards: Array<{
      soc_id: string;
      report_date: string;
      shift: string;
      site_id: string;
      location_id: string;
      category: string;
      severity: string;
      summary: string;
    }>;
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
  }
> = {
  th: {
    liveBadge: 'อัปเดตสด REAL-TIME',
    pausedBadge: 'หยุดพักอัตโนมัติ',
    lastSync: 'อัปเดตล่าสุด',
    refreshNow: 'รีเฟรชทันที',
    openSheet: 'เปิด Google Sheet',
    allSites: 'ทุกแท่น',
    kpiApprovedSoc: 'บัตร SOC ที่รับรองแล้ว',
    kpiHighCrit: 'ความเสี่ยงสูง / วิกฤต',
    kpiPtw: 'ใบอนุญาตงาน PTW',
    kpiPending: 'คิว SOC ค้างดำเนินการ',
    kpiAudit: 'รายการตรวจ Audit List',
    kpiClosure: 'อัตราปิดงาน & ระบบ',
    chartSocPareto: 'สัดส่วนบัตร SOC ตามหมวดหมู่ (รวม vs เสี่ยงสูง)',
    chartPtwTypes: 'ใบอนุญาต PTW แยกตามประเภทงาน (200 รายการ)',
    chartAuditCompliance: 'ผลตรวจ Audit Compliance & Non-Conformance',
    chartDailyTrend: 'แนวโน้มบัตร SOC รายวัน (รวม · กะเช้า · กะดึก)',
    chartPendingStages: 'คิว SOC Pending Item แยกตามขั้นตอนและระดับเสี่ยง',
    drilldownTitle: 'ตารางข้อมูลสดแบบ Real-time (ค้นหาและกรองได้ทันที)',
    searchPlaceholder: 'ค้นหารหัส, พื้นที่, รายละเอียด หรือผู้รับผิดชอบ...',
    highRiskOnly: 'เฉพาะเสี่ยงสูง / เลยกำหนด',
    showing: 'แสดง',
    of: 'จาก',
    rowsUnit: 'รายการ',
    sourceLive: 'PostgreSQL + Google Sheets สด',
    sourceSynced: 'PostgreSQL สด + ชุดข้อมูล 200×3 แถว',
    loading: 'กำลังเชื่อมต่อข้อมูล Real-time...',
    errorLoad: 'ไม่สามารถดึงข้อมูล Real-time ได้ (กรุณาตรวจสอบการเชื่อมต่อ)',
  },
  en: {
    liveBadge: 'REAL-TIME LIVE',
    pausedBadge: 'AUTO-SYNC PAUSED',
    lastSync: 'Last sync',
    refreshNow: 'Refresh Now',
    openSheet: 'Open Google Sheet',
    allSites: 'All Rigs',
    kpiApprovedSoc: 'Approved SOC Cards',
    kpiHighCrit: 'High & Critical Risk',
    kpiPtw: 'PTW Permits Register',
    kpiPending: 'SOC Pending Queue',
    kpiAudit: 'Audit List Findings',
    kpiClosure: 'Action Closure & Health',
    chartSocPareto: 'SOC Categories (Total vs High/Critical)',
    chartPtwTypes: 'PTW Permits by Work Type (200 Feed)',
    chartAuditCompliance: 'Audit Compliance & Finding Breakdown',
    chartDailyTrend: 'Daily Approved SOC Trend (Total · Day · Night)',
    chartPendingStages: 'SOC Pending Backlog by Stage & Severity',
    drilldownTitle: 'Live Operational Data Explorer (Instant Search & Filter)',
    searchPlaceholder: 'Search ID, location, description, owner...',
    highRiskOnly: 'High Risk / Overdue Only',
    showing: 'Showing',
    of: 'of',
    rowsUnit: 'rows',
    sourceLive: 'PostgreSQL + Google Sheets Live',
    sourceSynced: 'PostgreSQL Live + Synced 200×3 Sheet Feed',
    loading: 'Connecting real-time telemetry...',
    errorLoad: 'Unable to fetch real-time telemetry.',
  },
  ja: {
    liveBadge: 'リアルタイム稼働中',
    pausedBadge: '自動更新一時停止',
    lastSync: '最終更新',
    refreshNow: '今すぐ更新',
    openSheet: 'Google Sheetを開く',
    allSites: '全リグ',
    kpiApprovedSoc: '承認済みSOCカード',
    kpiHighCrit: '高・重大リスク',
    kpiPtw: '作業許可書 (PTW)',
    kpiPending: 'SOC保留キュー',
    kpiAudit: '監査リスト (Audit)',
    kpiClosure: '処置完了率・稼働状態',
    chartSocPareto: 'SOC区分別内訳（合計 vs 高・重大リスク）',
    chartPtwTypes: 'PTW作業区分別内訳（200件フィード）',
    chartAuditCompliance: '監査適合率・指摘事項内訳',
    chartDailyTrend: '日別SOC承認推移（合計・日勤・夜勤）',
    chartPendingStages: 'SOC保留ステータス・リスク別内訳',
    drilldownTitle: 'リアルタイム運用データ一覧（即時検索・フィルタ）',
    searchPlaceholder: 'ID・エリア・内容・担当者で検索...',
    highRiskOnly: '高リスク・期限超過のみ',
    showing: '表示中',
    of: '/',
    rowsUnit: '件',
    sourceLive: 'PostgreSQL + Google Sheets ライブ連携',
    sourceSynced: 'PostgreSQL ライブ + 200×3シート同期',
    loading: 'リアルタイムデータを読み込み中...',
    errorLoad: 'リアルタイムデータの取得に失敗しました。',
  },
};

function badgeClass(value: string): string {
  const v = value.toLowerCase();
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

export default function RealtimeOpsDashboard({
  shiftFilter,
}: {
  shiftFilter: 'ALL' | 'Day' | 'Night';
}) {
  const { activeUser } = useSocStore();
  const { uiLang } = useUiLanguage();
  const L = LABELS[uiLang];

  const [siteFilter, setSiteFilter] = useState<'ALL' | 'RIG-ALPHA' | 'RIG-BRAVO'>(
    activeUser.siteId === 'RIG-ALPHA' || activeUser.siteId === 'RIG-BRAVO' ? activeUser.siteId : 'ALL'
  );
  const [intervalSec, setIntervalSec] = useState<0 | 5 | 10 | 30>(10);
  const [data, setData] = useState<RealtimePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [lastTickTime, setLastTickTime] = useState<string>('');
  const [feedTab, setFeedTab] = useState<'ptw' | 'soc_pending' | 'audit_list' | 'soc_live'>('ptw');
  const [search, setSearch] = useState('');
  const [highRiskOnly, setHighRiskOnly] = useState(false);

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

  useEffect(() => {
    if (intervalSec === 0) return;
    const id = window.setInterval(() => {
      void fetchRealtime(false);
    }, intervalSec * 1000);
    return () => window.clearInterval(id);
  }, [intervalSec, fetchRealtime]);

  const filteredTableRows = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    const todayIso = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

    if (feedTab === 'soc_live') {
      return data.soc_live.recent_cards.filter((r) => {
        if (highRiskOnly && r.severity !== 'Critical' && r.severity !== 'High') return false;
        if (!q) return true;
        return `${r.soc_id} ${r.location_id} ${r.category} ${r.summary}`.toLowerCase().includes(q);
      });
    }

    const sourceRows =
      feedTab === 'ptw'
        ? data.modules.ptw.rows
        : feedTab === 'soc_pending'
        ? data.modules.soc_pending.rows
        : data.modules.audit_list.rows;

    return sourceRows.filter((r) => {
      if (highRiskOnly) {
        if (feedTab === 'ptw') {
          const isHot =
            r.Permit_Type === 'Hot Work' ||
            r.Permit_Type === 'Confined Space' ||
            r.Status === 'Suspended' ||
            r.SIMOPS_Conflict === 'Hold - Review';
          if (!isHot) return false;
        } else if (feedTab === 'soc_pending') {
          const isHigh =
            r.Severity === 'Critical' ||
            r.Severity === 'High' ||
            (Boolean(r.Due_Date) && r.Due_Date < todayIso);
          if (!isHigh) return false;
        } else if (feedTab === 'audit_list') {
          const isMajor =
            r.Finding_Type === 'Major Non-Conformance' ||
            r.Risk_Rating === 'Critical' ||
            r.Risk_Rating === 'High' ||
            r.Status === 'Overdue';
          if (!isMajor) return false;
        }
      }
      if (!q) return true;
      return Object.values(r).join(' ').toLowerCase().includes(q);
    });
  }, [data, feedTab, search, highRiskOnly]);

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

  return (
    <div className="space-y-5">
      {/* Live Real-Time Control Ribbon */}
      <div className="bg-[#0C1D30] text-white rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold tracking-wide ${
              intervalSec > 0
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                : 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                intervalSec > 0 ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
              }`}
            />
            {intervalSec > 0 ? L.liveBadge : L.pausedBadge}
          </span>

          <span className="text-xs text-slate-300 inline-flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 text-amber-400" />
            {modules.sheets_source === 'google_sheets_live' ? L.sourceLive : L.sourceSynced}
          </span>

          <span className="hidden sm:inline text-xs font-mono text-slate-400">
            · {L.lastSync}: {lastTickTime || '—'} · DB {data.db_latency_ms}ms
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeUser.siteId === 'ALL' && (
            <select
              value={siteFilter}
              onChange={(e) => setSiteFilter(e.target.value as 'ALL' | 'RIG-ALPHA' | 'RIG-BRAVO')}
              className="rounded-md bg-white/10 border border-white/15 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400"
            >
              <option value="ALL" className="text-slate-900">
                {L.allSites}
              </option>
              <option value="RIG-ALPHA" className="text-slate-900">
                RIG-ALPHA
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

      {/* Row 1: 6 Executive Real-Time KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <div className="bg-white border border-slate-200 rounded-lg p-4 border-t-4 border-t-[#0F2942]">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {L.kpiApprovedSoc}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#0F2942]">
            {soc.approved_cards}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono">
            Day {soc.day_cards} · Night {soc.night_cards}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 border-t-4 border-t-red-600">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-red-700">
            {L.kpiHighCrit}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-red-700">
            {soc.high_critical}
          </div>
          <div className="mt-1 text-[11px] text-red-700/80 font-mono">
            Crit {soc.critical} · High {soc.high}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 border-t-4 border-t-blue-600">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-blue-800 flex items-center justify-between">
            <span>{L.kpiPtw}</span>
            <Wrench className="w-3.5 h-3.5 text-blue-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {modules.ptw.active_or_pending}{' '}
            <span className="text-xs font-normal text-slate-400">/ {modules.ptw.total}</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-600 font-mono">
            Hot/CS {modules.ptw.high_risk_permits} · SIMOPS {modules.ptw.simops_hold}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 border-t-4 border-t-amber-500">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-800 flex items-center justify-between">
            <span>{L.kpiPending}</span>
            <Clock className="w-3.5 h-3.5 text-amber-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-amber-700">
            {modules.soc_pending.total}
          </div>
          <div className="mt-1 text-[11px] text-red-700 font-mono font-medium">
            High+Crit {modules.soc_pending.high_critical} · Overdue {modules.soc_pending.overdue}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 border-t-4 border-t-teal-600">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-teal-800 flex items-center justify-between">
            <span>{L.kpiAudit}</span>
            <FileCheck2 className="w-3.5 h-3.5 text-teal-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {modules.audit_list.compliance_pct}%
          </div>
          <div className="mt-1 text-[11px] text-slate-600 font-mono">
            Open {modules.audit_list.open_total} · Major NC {modules.audit_list.major_nc}
          </div>
        </div>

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

      {/* Row 2: 3 Visual Analytics Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Chart 1: SOC Category Pareto */}
        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#0F2942]">
              {L.chartSocPareto}
            </h3>
            <span className="text-[11px] font-mono text-slate-400">n={soc.approved_cards}</span>
          </div>
          <div className="space-y-2.5">
            {soc.by_category.map((cat) => (
              <div key={cat.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-700 font-medium truncate pr-2">{cat.label}</span>
                  <span className="font-mono text-[11px] tabular-nums text-slate-700 shrink-0">
                    {cat.total}{' '}
                    {cat.high_crit > 0 && (
                      <span className="text-[#D95D18] font-semibold">({cat.high_crit} H/C)</span>
                    )}
                  </span>
                </div>
                <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden flex">
                  <div
                    className="h-full bg-[#0F2942] transition-all duration-500"
                    style={{ width: `${Math.max(4, (cat.total / maxCat) * 100)}%` }}
                  />
                </div>
                {cat.high_crit > 0 && (
                  <div className="h-1 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#D95D18] transition-all duration-500"
                      style={{ width: `${Math.max(4, (cat.high_crit / maxCat) * 100)}%` }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Chart 2: PTW Permits by Work Type */}
        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#0F2942]">
              {L.chartPtwTypes}
            </h3>
            <span className="text-[11px] font-mono text-blue-700 font-semibold">
              {modules.ptw.closure_pct}% Closed
            </span>
          </div>
          <div className="space-y-2.5">
            {modules.ptw.by_type.map((item) => {
              const isHighRiskType =
                item.label === 'Hot Work' || item.label === 'Confined Space';
              return (
                <div key={item.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-700 font-medium truncate pr-2">{item.label}</span>
                    <span className="font-mono text-[11px] tabular-nums font-semibold text-slate-800">
                      {item.count}
                    </span>
                  </div>
                  <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        isHighRiskType ? 'bg-[#D95D18]' : 'bg-blue-600'
                      }`}
                      style={{ width: `${Math.max(5, (item.count / maxPtw) * 100)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-1.5">
            {modules.ptw.by_status.map((st) => (
              <span
                key={st.label}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium ${badgeClass(
                  st.label
                )}`}
              >
                {st.label}: <strong className="font-mono">{st.count}</strong>
              </span>
            ))}
          </div>
        </section>

        {/* Chart 3: Audit Compliance Donut */}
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
              {donutSlices.map((s) => (
                <circle
                  key={s.label}
                  cx="60"
                  cy="60"
                  r={donutRadius}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="14"
                  strokeDasharray={`${s.len} ${donutCirc}`}
                  strokeDashoffset={s.offset}
                  transform="rotate(-90 60 60)"
                />
              ))}
              <text
                x="60"
                y="57"
                textAnchor="middle"
                className="fill-[#0F2942] font-mono font-bold text-[16px]"
              >
                {modules.audit_list.closure_pct}%
              </text>
              <text x="60" y="71" textAnchor="middle" className="fill-slate-500 text-[9px]">
                Closed
              </text>
            </svg>

            <div className="flex-1 space-y-2 min-w-0">
              {donutSlices.map((s) => (
                <div key={s.label} className="flex items-center justify-between gap-2 text-xs">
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
                </div>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-1.5">
            {modules.audit_list.by_status.map((st) => (
              <span
                key={st.label}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium ${badgeClass(
                  st.label
                )}`}
              >
                {st.label}: <strong className="font-mono">{st.count}</strong>
              </span>
            ))}
          </div>
        </section>
      </div>

      {/* Row 3: Daily SOC Trend Line Chart + SOC Pending Stages */}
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
            <svg viewBox={`0 0 ${chartW} ${chartH + 22}`} className="w-full min-w-[420px] h-48">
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
                return (
                  <g key={d.date}>
                    <circle cx={cx} cy={cy} r="3.5" fill="#0F2942" />
                    <text
                      x={cx}
                      y={Number(cy) - 7}
                      textAnchor="middle"
                      className="fill-[#0F2942] font-mono font-semibold text-[10px]"
                    >
                      {d.total}
                    </text>
                    <text
                      x={cx}
                      y={chartH + 12}
                      textAnchor="middle"
                      className="fill-slate-500 font-mono text-[9.5px]"
                    >
                      {d.date.slice(5)}
                    </text>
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
          <div className="space-y-2.5">
            {modules.soc_pending.by_stage.map((st) => (
              <div key={st.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-slate-700">{st.label}</span>
                  <span className="font-mono text-[11px] font-semibold text-slate-900">
                    {st.count}
                  </span>
                </div>
                <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-500 rounded-full transition-all duration-500"
                    style={{ width: `${Math.max(5, (st.count / maxStage) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-slate-100 grid grid-cols-4 gap-2 text-center">
            {['Critical', 'High', 'Medium', 'Low'].map((sev) => {
              const found = modules.soc_pending.by_severity.find((x) => x.label === sev)?.count || 0;
              return (
                <div key={sev} className={`rounded-md border px-2 py-1.5 ${badgeClass(sev)}`}>
                  <div className="text-[10px] font-semibold">{sev}</div>
                  <div className="font-mono text-sm font-bold">{found}</div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Row 4: Live Searchable 200-Row Data Explorer */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-[#0F2942]" />
            <h3 className="text-sm font-semibold text-slate-900">{L.drilldownTitle}</h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
              {(
                [
                  { id: 'ptw', label: `PTW (${modules.ptw.total})` },
                  { id: 'soc_pending', label: `SOC Pending (${modules.soc_pending.total})` },
                  { id: 'audit_list', label: `Audit List (${modules.audit_list.total})` },
                  { id: 'soc_live', label: `SOC Live (${soc.approved_cards})` },
                ] as const
              ).map((tb) => (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => setFeedTab(tb.id)}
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
          </div>
        </div>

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
              {L.showing} {Math.min(filteredTableRows.length, 60)} {L.of} {filteredTableRows.length}{' '}
              {L.rowsUnit}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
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
                {(filteredTableRows as Array<Record<string, string>>).slice(0, 60).map((r) => (
                  <tr key={r.PTW_No} className="hover:bg-slate-50">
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
                    <td className="px-4 py-2 text-slate-700 max-w-xs truncate" title={r.Work_Description}>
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
                {(filteredTableRows as Array<Record<string, string>>).slice(0, 60).map((r) => (
                  <tr key={r.Pending_ID} className="hover:bg-slate-50">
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
                    <td className="px-4 py-2 text-slate-700 max-w-xs truncate" title={r.Observation_Summary}>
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
                {(filteredTableRows as Array<Record<string, string>>).slice(0, 60).map((r) => (
                  <tr key={r.Audit_ID} className="hover:bg-slate-50">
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
                    <td className="px-4 py-2 text-slate-700 max-w-xs truncate" title={r.Finding_Description}>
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
                {(
                  filteredTableRows as RealtimePayload['soc_live']['recent_cards']
                ).map((r) => (
                  <tr key={r.soc_id} className="hover:bg-slate-50">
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
                    <td className="px-4 py-2 text-slate-700 max-w-md truncate" title={r.summary}>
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
    </div>
  );
}
