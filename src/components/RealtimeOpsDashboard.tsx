import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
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
import { apiUrl, fetchApiHealth, getApiHeaders, type ApiHealthInfo } from '../lib/api';
import {
  computeDefaultPeriodLabel,
  openPrintableDailyReport,
} from '../lib/dailyReportPrint';
import { useUiLanguage } from '../lib/i18n';
import { CreateOpsRecordModal } from './dashboard/CreateOpsRecordModal';
import {
  DailyReportActionModal,
  type DailyReportModalMode,
} from './dashboard/DailyReportActionModal';
import { RecordInspectorDrawer } from './dashboard/RecordInspectorDrawer';
import {
  ReportActionsMenu,
  type ReportActionType,
} from './dashboard/ReportActionsMenu';
import {
  EMPTY_FILTERS,
  LABELS,
  badgeClass,
  downloadRowsCsv,
  type CrossFilterState,
  type FeedTab,
  type RealtimePayload,
  type SocLiveCardRow,
} from './dashboard/realtimeTypes';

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
  // Daily Report Actions state (Create / Print PDF / Print & Email / Save to DB)
  const [reportModalMode, setReportModalMode] = useState<DailyReportModalMode | null>(null);
  const [apiHealth, setApiHealth] = useState<ApiHealthInfo | null>(null);

  useEffect(() => {
    let active = true;
    fetchApiHealth().then((info) => {
      if (active && info) setApiHealth(info);
    });
    return () => {
      active = false;
    };
  }, []);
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
        <RefreshCw className="w-6 h-6 text-[#005CA9] animate-spin mx-auto" />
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
      {/* Live Real-Time Control Ribbon — Medco Executive Gradient */}
      <div
        style={{ background: 'linear-gradient(120deg, #07192E 0%, #004A88 65%, #0062B2 100%)' }}
        className="text-white rounded-2xl px-5 py-4 flex flex-wrap items-center justify-between gap-3 shadow-[0_8px_24px_-8px_rgba(0,92,169,0.32)] border border-white/10"
      >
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
            <Radio className="w-3.5 h-3.5 text-sky-300" />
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
              <Calendar className="w-3.5 h-3.5 text-[#005CA9]" />
              <span className="font-semibold text-slate-700">{L.dateRange}:</span>
              <input
                type="date"
                value={filters.dateFrom}
                onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value, selectedDate: null }))}
                className="rounded border border-slate-300 px-2 py-1 text-[11px] font-mono text-slate-800 focus:border-[#005CA9] focus:outline-none"
              />
              <span className="text-slate-400">–</span>
              <input
                type="date"
                value={filters.dateTo}
                onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value, selectedDate: null }))}
                className="rounded border border-slate-300 px-2 py-1 text-[11px] font-mono text-slate-800 focus:border-[#005CA9] focus:outline-none"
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
              <Filter className="w-3.5 h-3.5 text-[#005CA9]" />
              <label htmlFor="severity-slicer-select" className="font-semibold text-slate-700">
                {L.severitySlicer}:
              </label>
              <select
                id="severity-slicer-select"
                value={filters.severity || ''}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, severity: e.target.value ? e.target.value : null }))
                }
                className={`rounded-md border px-2.5 py-1 text-xs font-semibold focus:border-[#005CA9] focus:outline-none cursor-pointer transition-colors ${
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
                <Clock className="w-3.5 h-3.5 text-[#005CA9]" />
                <label htmlFor="shift-slicer-select" className="font-semibold text-slate-700">
                  {uiLang === 'th' ? 'กะ:' : uiLang === 'ja' ? 'シフト:' : 'Shift:'}
                </label>
                <select
                  id="shift-slicer-select"
                  value={shiftFilter}
                  onChange={(e) => onShiftChange(e.target.value as 'ALL' | 'Day' | 'Night')}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 hover:border-slate-400 focus:border-[#005CA9] focus:outline-none cursor-pointer"
                >
                  <option value="ALL">{t.pages.dashboard.shiftAll}</option>
                  <option value="Day">{t.pages.dashboard.shiftDay}</option>
                  <option value="Night">{t.pages.dashboard.shiftNight}</option>
                </select>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-auto">
            <ReportActionsMenu
              role={activeUser.role}
              emailConfigured={Boolean(apiHealth?.integrations?.email_configured)}
              emailSendingEnabled={Boolean(apiHealth?.integrations?.email_sending_enabled)}
              disabled={!data}
              onSelect={(action: ReportActionType) => {
                if (action === 'print') {
                  const res = openPrintableDailyReport({
                    periodLabel: computeDefaultPeriodLabel({
                      site: siteFilter,
                      shift: shiftFilter,
                      dateFrom: filters.dateFrom,
                      dateTo: filters.dateTo,
                      selectedDate: filters.selectedDate,
                    }),
                    generatedBy: activeUser.name,
                    statusLabel: 'Live Dashboard Preview',
                    lang: uiLang,
                    filters: {
                      site: siteFilter,
                      shift: shiftFilter,
                      dateFrom: filters.dateFrom,
                      dateTo: filters.dateTo,
                      selectedDate: filters.selectedDate,
                      severity: filters.severity,
                      highRiskOnly,
                      activeChipLabels: activeChips.map((c) => c.label),
                    },
                    socRows: crossFiltered.soc,
                    ptwRows: crossFiltered.ptw,
                    socPendingRows: crossFiltered.socPending,
                    auditRows: crossFiltered.auditList,
                  });
                  if (!res.ok) {
                    setCrudNotice({ type: 'error', text: res.error });
                  }
                  return;
                }
                setReportModalMode(action);
              }}
            />

            {activeChips.length > 0 && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 text-xs font-semibold text-red-700"
              >
                <RotateCcw className="w-3 h-3" />
                {L.clearAll} ({activeChips.length})
              </button>
            )}
          </div>
        </div>

        {/* Active Cross-Filter Chips or Power BI Usage Hint */}
        {activeChips.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
            {activeChips.map((chip) => (
              <span
                key={chip.key}
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#005CA9] text-white text-[11px] font-medium"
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
          className={`text-left bg-white border rounded-2xl p-4 border-t-2 border-t-[#005CA9] transition-all hover:shadow-md ${
            feedTab === 'soc_live' ? 'ring-2 ring-[#005CA9]/25 border-[#005CA9]' : 'border-slate-200'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {L.kpiApprovedSoc}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#005CA9]">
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
          className={`text-left bg-white border rounded-2xl p-4 border-t-2 border-t-red-500 transition-all hover:shadow-md ${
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
          className={`text-left bg-white border rounded-2xl p-4 border-t-2 border-t-[#005CA9] transition-all hover:shadow-md ${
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
          className={`text-left bg-white border rounded-2xl p-4 border-t-2 border-t-amber-500 transition-all hover:shadow-md ${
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
          className={`text-left bg-white border rounded-2xl p-4 border-t-2 border-t-teal-600 transition-all hover:shadow-md ${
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

        <div className="bg-white border border-slate-200 rounded-2xl p-4 border-t-2 border-t-emerald-500">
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
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#005CA9]">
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
                      ? 'bg-[#005CA9]/8 ring-1 ring-[#005CA9]'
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
                      className="h-full bg-[#005CA9] transition-all duration-300"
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
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#005CA9]">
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
                      ? 'ring-2 ring-[#005CA9] scale-[1.03] ' + badgeClass(st.label)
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
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#005CA9]">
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
                className="fill-[#005CA9] font-mono font-bold text-[15px]"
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
                        ? 'bg-slate-100 ring-1 ring-[#005CA9] font-semibold'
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
                      ? 'ring-2 ring-[#005CA9] scale-[1.03] ' + badgeClass(st.label)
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
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#005CA9]">
              {L.chartDailyTrend}
            </h3>
            <div className="flex items-center gap-3 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-0.5 bg-[#005CA9] inline-block" /> Total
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
              {totalArea && <polygon points={totalArea} fill="#005CA9" fillOpacity="0.07" />}
              {totalLine && <polyline points={totalLine} fill="none" stroke="#005CA9" strokeWidth="2.5" />}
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
                      fill={isSelected ? '#D95D18' : '#005CA9'}
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                    />
                    <text
                      x={cx}
                      y={Number(cy) - 9}
                      textAnchor="middle"
                      className={`font-mono font-bold text-[10px] ${
                        isSelected ? 'fill-[#D95D18]' : 'fill-[#005CA9]'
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
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#005CA9]">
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
                    active ? 'ring-2 ring-[#005CA9] scale-[1.03]' : 'hover:opacity-85'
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
            <ClipboardList className="w-4 h-4 text-[#005CA9]" />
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
                      ? 'bg-white text-[#005CA9] shadow-xs font-semibold'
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
              <Download className="w-3.5 h-3.5 text-[#005CA9]" />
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
              className="w-full pl-8 pr-3 py-1.5 rounded-md border border-slate-300 bg-white text-xs text-slate-900 focus:border-[#005CA9] focus:outline-none"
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
                    <td className="px-4 py-2 font-mono font-semibold text-[#005CA9] whitespace-nowrap">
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
                    <td className="px-4 py-2 font-mono font-semibold text-[#005CA9] whitespace-nowrap">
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
                    <td className="px-4 py-2 font-mono font-semibold text-[#005CA9] whitespace-nowrap">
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
                    <td className="px-4 py-2 font-mono font-semibold text-[#005CA9] whitespace-nowrap">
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
        <RecordInspectorDrawer
          activeDetailRow={activeDetailRow}
          activeDetailId={activeDetailId}
          selectedRecordIdx={selectedRecordIdx}
          totalFilteredRows={filteredTableRows.length}
          isDetailOverdue={isDetailOverdue}
          canManageOps={canManageOps}
          feedTab={feedTab}
          crudBusy={crudBusy}
          copiedId={copiedId}
          labels={L}
          onClose={() => setSelectedRecordIdx(null)}
          onPrev={() => setSelectedRecordIdx((i) => (i !== null && i > 0 ? i - 1 : i))}
          onNext={() =>
            setSelectedRecordIdx((i) =>
              i !== null && i < filteredTableRows.length - 1 ? i + 1 : i
            )
          }
          onCopyId={() => void handleCopyId()}
          onOpenInReview={(socId) => {
            setSelectedCardId(socId);
            setSelectedRecordIdx(null);
            setRoute('/admin/review');
          }}
          onUpdateStatus={(kind, id, status) => void handleUpdateRecordStatus(kind, id, status)}
        />
      )}

      {/* Daily Report Actions Modal (Create / Save / Print & Email) */}
      <DailyReportActionModal
        mode={reportModalMode}
        onClose={() => setReportModalMode(null)}
        filters={{
          site: siteFilter,
          shift: shiftFilter,
          dateFrom: filters.dateFrom,
          dateTo: filters.dateTo,
          selectedDate: filters.selectedDate,
          severity: filters.severity,
          highRiskOnly,
          activeChipLabels: activeChips.map((c) => c.label),
        }}
        socRows={crossFiltered.soc}
        ptwRows={crossFiltered.ptw}
        socPendingRows={crossFiltered.socPending}
        auditRows={crossFiltered.auditList}
        health={apiHealth}
        onCompleted={(notice) => setCrudNotice(notice)}
      />

      {/* P2 Create PTW / Audit Modal */}
      {createModal && (
        <CreateOpsRecordModal
          mode={createModal}
          crudBusy={crudBusy}
          ptwForm={ptwForm}
          setPtwForm={setPtwForm}
          auditForm={auditForm}
          setAuditForm={setAuditForm}
          onSubmitPtw={handleCreatePtw}
          onSubmitAudit={handleCreateAudit}
          onClose={() => setCreateModal(null)}
        />
      )}
    </div>
  );
}
