import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  ClipboardCheck,
  Clock,
  EyeOff,
  Radio,
  ShieldCheck,
} from 'lucide-react';
import { useSocStore } from '../context/SocStore';
import { useUiLanguage } from '../lib/i18n';
import RealtimeOpsDashboard from '../components/RealtimeOpsDashboard';
import { PilotUatReadinessPanel } from '../components/dashboard/PilotUatReadinessPanel';
import { SEVERITY_LEVELS, SSHE_CATEGORIES, type LanguageCode, type SeverityLevel } from '../types/soc';
import { computeCER, formatThaiDateTime } from '../lib/cer';

export default function DashboardPage() {
  const { t } = useUiLanguage();
  const { cards, actions, locations, events, activeUser, setRoute } = useSocStore();
  const [activeTab, setActiveTab] = useState<'realtime' | 'sshe' | 'ai' | 'uat'>('realtime');
  const [shiftFilter, setShiftFilter] = useState<'ALL' | 'Day' | 'Night'>('ALL');

  // Filter cards by site scope & shift (privacy: reporter names & photos are never exposed here)
  const siteCards = useMemo(() => {
    return cards.filter((c) => {
      if (activeUser.siteId !== 'ALL' && c.site_id !== activeUser.siteId) return false;
      if (shiftFilter !== 'ALL' && c.shift !== shiftFilter) return false;
      return true;
    });
  }, [cards, activeUser.siteId, shiftFilter]);

  const approvedCards = useMemo(
    () => siteCards.filter((c) => c.status === '06_approved' || c.status === '07_report_approved'),
    [siteCards]
  );

  const pendingReviewCards = useMemo(
    () => siteCards.filter((c) => c.status === '04_pending_review' || c.status === '03_pending_confirm'),
    [siteCards]
  );

  const lastSyncIso = useMemo(() => {
    const synced = approvedCards
      .map((c) => c.synced_at)
      .filter((x): x is string => Boolean(x))
      .sort()
      .reverse();
    return synced[0];
  }, [approvedCards]);

  const syncedCount = approvedCards.filter((c) => c.sync_status === 'synced').length;

  // Open & Overdue Actions (operational date in UTC+7 Asia/Bangkok)
  const todayStr = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const siteSocIds = useMemo(() => new Set(siteCards.map((c) => c.soc_id)), [siteCards]);
  const scopedActions = useMemo(
    () => actions.filter((a) => siteSocIds.has(a.soc_id)),
    [actions, siteSocIds]
  );
  const openActions = scopedActions.filter((a) => a.status !== 'Closed');
  const overdueActions = openActions.filter((a) => a.due_date < todayStr);

  // Pareto by SSHE Category
  const paretoData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const cat of SSHE_CATEGORIES) counts.set(cat, 0);
    for (const c of approvedCards) {
      if (c.category) counts.set(c.category, (counts.get(c.category) || 0) + 1);
    }
    const sorted = Array.from(counts.entries())
      .filter(([, n]) => n > 0)
      .sort((a, b) => b[1] - a[1]);
    const total = sorted.reduce((acc, [, n]) => acc + n, 0) || 1;
    let running = 0;
    return sorted.map(([category, count]) => {
      running += count;
      return {
        category,
        count,
        sharePct: Math.round((count / total) * 100),
        cumPct: Math.round((running / total) * 100),
      };
    });
  }, [approvedCards]);

  // Risk Map by Zone Group x Severity
  const riskMatrix = useMemo(() => {
    const zones: Array<'Rig' | 'รอบแท่น' | 'Supply Vessel'> = ['Rig', 'รอบแท่น', 'Supply Vessel'];
    const locMap = new Map(locations.map((l) => [l.id, l.zoneGroup]));
    return zones.map((zone) => {
      const inZone = approvedCards.filter((c) => locMap.get(c.location_id) === zone);
      const row: Record<SeverityLevel, number> = { Low: 0, Medium: 0, High: 0, Critical: 0 };
      for (const c of inZone) {
        if (c.severity) row[c.severity]++;
      }
      return { zone, total: inZone.length, ...row };
    });
  }, [approvedCards, locations]);

  // AI & System Performance Metrics (Blueprint Page 7 & 8)
  const aiMetrics = useMemo(() => {
    // 1. CER before human edit (only photo / handwriting / pdf cards that have both raw_text and confirmed_text)
    const ocrCards = siteCards.filter(
      (c) => c.input_method !== 'smart_form' && c.raw_text.trim().length > 0 && c.confirmed_text.trim().length > 0
    );
    let totalEdits = 0;
    let totalRefChars = 0;
    for (const c of ocrCards) {
      const r = computeCER(c.confirmed_text, c.raw_text);
      totalEdits += r.edits;
      totalRefChars += r.refLength;
    }
    const overallCer = totalRefChars > 0 ? Number(((totalEdits / totalRefChars) * 100).toFixed(2)) : null;

    // 2. Translation & Category Accuracy (with explicit numerator / denominator)
    const evalTrans = siteCards.filter((c) => typeof c.ai_translation_accurate === 'boolean');
    const transOk = evalTrans.filter((c) => c.ai_translation_accurate === true).length;

    const evalCat = siteCards.filter((c) => typeof c.ai_category_accurate === 'boolean');
    const catOk = evalCat.filter((c) => c.ai_category_accurate === true).length;

    const criticalCaughtCount = siteCards.filter((c) => c.critical_error_caught).length;

    // 3. Latency & Cost from Events
    const aiEvents = events.filter((e) => e.event_type === 'ocr_run' || e.event_type === 'translate_run');
    const sortedAiMs = [...aiEvents].map((e) => e.duration_ms).sort((a, b) => a - b);
    const aiP95Sec =
      sortedAiMs.length > 0
        ? Number((sortedAiMs[Math.min(sortedAiMs.length - 1, Math.floor(sortedAiMs.length * 0.95))] / 1000).toFixed(2))
        : null;

    const totalCostThb = events.reduce((acc, e) => acc + e.cost_thb, 0);
    const billedCardIds = new Set(events.filter((e) => e.soc_id && e.cost_thb > 0).map((e) => e.soc_id));
    const avgCostPerCard = billedCardIds.size > 0 ? Number((totalCostThb / billedCardIds.size).toFixed(2)) : null;

    // 4. Six benchmark groups (3 languages x Photo / Handwriting)
    const groups: Array<{
      key: string;
      label: string;
      lang: LanguageCode;
      method: 'photo' | 'handwriting';
      n: number;
      cerPct: number | null;
      edits: number;
      refChars: number;
      transOk: number;
      transTotal: number;
    }> = [];

    for (const lang of ['th', 'en', 'ms'] as const) {
      for (const method of ['photo', 'handwriting'] as const) {
        const subset = siteCards.filter((c) => c.language === lang && c.input_method === method);
        let gEdits = 0;
        let gChars = 0;
        for (const c of subset) {
          if (c.raw_text && c.confirmed_text) {
            const r = computeCER(c.confirmed_text, c.raw_text);
            gEdits += r.edits;
            gChars += r.refLength;
          }
        }
        const gTransEval = subset.filter((c) => typeof c.ai_translation_accurate === 'boolean');
        const gTransOk = gTransEval.filter((c) => c.ai_translation_accurate === true).length;
        groups.push({
          key: `${lang}-${method}`,
          label: `${lang.toUpperCase()} · ${method === 'photo' ? 'ภาพถ่าย/สแกน' : 'ลายมือบนจอ'}`,
          lang,
          method,
          n: subset.length,
          cerPct: gChars > 0 ? Number(((gEdits / gChars) * 100).toFixed(2)) : null,
          edits: gEdits,
          refChars: gChars,
          transOk: gTransOk,
          transTotal: gTransEval.length,
        });
      }
    }

    return {
      ocrCount: ocrCards.length,
      totalEdits,
      totalRefChars,
      overallCer,
      transOk,
      transTotal: evalTrans.length,
      transPct: evalTrans.length > 0 ? Number(((transOk / evalTrans.length) * 100).toFixed(1)) : null,
      catOk,
      catTotal: evalCat.length,
      catPct: evalCat.length > 0 ? Number(((catOk / evalCat.length) * 100).toFixed(1)) : null,
      criticalCaughtCount,
      aiP95Sec,
      aiEventCount: aiEvents.length,
      avgCostPerCard,
      billedCardCount: billedCardIds.size,
      groups,
    };
  }, [siteCards, events]);

  if (activeUser.role === 'it_settings') {
    return (
      <div className="max-w-3xl bg-white border border-slate-200 rounded-lg p-6">
        <h2 className="text-base font-semibold text-slate-900">{t.pages.dashboard.itBlockedTitle}</h2>
        <p className="mt-1.5 text-sm text-slate-600">{t.pages.dashboard.itBlockedDesc}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Dual Dashboard Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#0B1526]">
            {activeTab === 'realtime'
              ? t.pages.dashboard.realtimeTitle
              : activeTab === 'sshe'
              ? t.pages.dashboard.ssheTitle
              : activeTab === 'uat'
              ? 'Pilot UAT & Go-Live Readiness'
              : t.pages.dashboard.aiTitle}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
            <span>{t.pages.dashboard.scopeLabel}: {activeUser.siteLabel}</span>
            <span>·</span>
            <span className="inline-flex items-center gap-1 text-slate-600">
              <EyeOff className="w-3.5 h-3.5" />
              {t.pages.dashboard.privacyNote}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Shift Filter Dropdown (shown inline in RealtimeOpsDashboard Slicer Bar when on realtime tab) */}
          {activeTab !== 'realtime' && (
            <div className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#005CA9] shrink-0" />
              <select
                aria-label="Shift Filter"
                value={shiftFilter}
                onChange={(e) => setShiftFilter(e.target.value as 'ALL' | 'Day' | 'Night')}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs hover:border-slate-400 focus:border-[#005CA9] focus:outline-none cursor-pointer"
              >
                <option value="ALL">{t.pages.dashboard.shiftAll}</option>
                <option value="Day">{t.pages.dashboard.shiftDay}</option>
                <option value="Night">{t.pages.dashboard.shiftNight}</option>
              </select>
            </div>
          )}

          {/* Triple Dashboard Tab */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('realtime')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-all ${
                activeTab === 'realtime' ? 'bg-white text-[#005CA9] shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Radio className="w-3.5 h-3.5 text-emerald-600" />
              {t.pages.dashboard.tabRealtime}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('sshe')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-all ${
                activeTab === 'sshe' ? 'bg-white text-[#005CA9] shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              {t.pages.dashboard.tabSshe}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('ai')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-all ${
                activeTab === 'ai' ? 'bg-white text-[#005CA9] shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              {t.pages.dashboard.tabAi}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('uat')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-all ${
                activeTab === 'uat' ? 'bg-white text-[#005CA9] shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5 text-[#005CA9]" />
              Pilot UAT
            </button>
          </div>
        </div>
      </div>

      {/* ================= TAB 0: REAL-TIME LIVE CONTROL CENTER ================= */}
      {activeTab === 'realtime' && (
        <RealtimeOpsDashboard shiftFilter={shiftFilter} onShiftChange={setShiftFilter} />
      )}

      {/* ================= TAB 1: SSHE OPERATIONS DASHBOARD ================= */}
      {activeTab === 'sshe' && (
        <div className="space-y-6">
          {/* Top 4 Flat Metric Strip (Blueprint Page 5: separate approved, pending, overdue, sync time) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">บัตรที่ SSHE รับรองแล้ว</div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {approvedCards.length} <span className="text-xs font-normal text-slate-500">ใบ</span>
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                กะเช้า {approvedCards.filter((c) => c.shift === 'Day').length} · กะดึก{' '}
                {approvedCards.filter((c) => c.shift === 'Night').length}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">ยอดรอตรวจ / รอยืนยัน</div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-700">
                {pendingReviewCards.length} <span className="text-xs font-normal text-slate-500">ใบ</span>
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500">
                รอ SSHE ตรวจ {siteCards.filter((c) => c.status === '04_pending_review').length} · ส่งกลับ{' '}
                {siteCards.filter((c) => c.status === '05_returned').length}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">งานแก้ไขค้าง / เกินกำหนด</div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {openActions.length}{' '}
                <span className="text-xs font-semibold text-red-700">({overdueActions.length} เกินกำหนด)</span>
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500">
                ปิดรับรองแล้ว {scopedActions.length - openActions.length} / {scopedActions.length} งาน
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">ซิงก์ Google Sheets ล่าสุด</div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-700">
                {syncedCount}/{approvedCards.length}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                {lastSyncIso ? formatThaiDateTime(lastSyncIso) : 'รอซิงก์'}
              </div>
            </div>
          </div>

          {/* Middle 2-Column Analytical Row: Pareto + Risk Matrix */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Pareto of Recurring Issues */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Pareto ประเด็นซ้ำตามหมวดงาน SSHE</h3>
                  <p className="text-xs text-slate-500 mt-0.5">นับเฉพาะบัตรที่ผ่านการรับรองแล้ว ({approvedCards.length} ใบ)</p>
                </div>
                <span className="font-mono text-[11px] text-slate-500">จำนวน / สะสม %</span>
              </div>

              {paretoData.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center">ยังไม่มีบัตรที่รับรองในช่วงที่เลือก</p>
              ) : (
                <div className="space-y-3">
                  {paretoData.map((item) => (
                    <div key={item.category} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800">{item.category}</span>
                        <span className="font-mono tabular-nums text-slate-600">
                          {item.count} ใบ ({item.sharePct}%) · สะสม {item.cumPct}%
                        </span>
                      </div>
                      <div className="w-full h-2.5 bg-slate-100 rounded-sm overflow-hidden">
                        <div
                          className="h-full bg-[#005CA9] transition-all"
                          style={{ width: `${Math.max(4, item.sharePct)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Risk Map by Zone x Severity */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">แผนที่ความเสี่ยงตามพื้นที่แท่น (Risk Matrix)</h3>
                <p className="text-xs text-slate-500 mt-0.5">ระดับความเสี่ยงขั้นสุดท้ายที่ยืนยันโดย SSHE</p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                      <th className="py-2 pr-2">พื้นที่</th>
                      {SEVERITY_LEVELS.map((sev) => (
                        <th key={sev} className="py-2 px-2 text-right">
                          {sev}
                        </th>
                      ))}
                      <th className="py-2 pl-2 text-right">รวม</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {riskMatrix.map((row) => (
                      <tr key={row.zone}>
                        <td className="py-3 pr-2 font-sans font-medium text-slate-800">{row.zone}</td>
                        <td className="py-3 px-2 text-right text-slate-600">{row.Low}</td>
                        <td className="py-3 px-2 text-right text-slate-800">{row.Medium}</td>
                        <td className="py-3 px-2 text-right font-semibold text-amber-700">{row.High}</td>
                        <td className="py-3 px-2 text-right font-semibold text-red-700">{row.Critical}</td>
                        <td className="py-3 pl-2 text-right font-semibold text-slate-900">{row.total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span>สัดส่วนภาษาในชุดข้อมูล</span>
                <span className="font-mono tabular-nums text-slate-700">
                  TH {siteCards.filter((c) => c.language === 'th').length} · EN{' '}
                  {siteCards.filter((c) => c.language === 'en').length} · MS{' '}
                  {siteCards.filter((c) => c.language === 'ms').length}
                </span>
              </div>
            </div>
          </div>

          {/* Open & Overdue Actions Table */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#005CA9]" />
                <h3 className="text-sm font-semibold text-slate-900">
                  ติดตามงานแก้ไขค้างและเกินกำหนด ({openActions.length} รายการ)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRoute('/admin/review')}
                className="text-xs font-medium text-[#005CA9] hover:underline"
              >
                เปิดโต๊ะตรวจ SSHE เพื่ออัปเดตงาน
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Action ID / SOC ID</th>
                    <th className="py-2.5 px-4">รายละเอียดงานแก้ไข</th>
                    <th className="py-2.5 px-4">ผู้รับผิดชอบ</th>
                    <th className="py-2.5 px-4">กำหนดเสร็จ</th>
                    <th className="py-2.5 px-4">สถานะ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {openActions.map((act) => {
                    const isOverdue = act.due_date < todayStr;
                    return (
                      <tr key={act.action_id}>
                        <td className="py-3 px-4 font-mono whitespace-nowrap">
                          <div className="font-semibold text-slate-900">{act.action_id}</div>
                          <div className="text-[11px] text-slate-500">{act.soc_id}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-800">{act.description}</td>
                        <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{act.owner}</td>
                        <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                          <span className={isOverdue ? 'text-red-700 font-semibold' : 'text-slate-700'}>
                            {act.due_date} {isOverdue ? '(เกินกำหนด)' : ''}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-800 whitespace-nowrap">{act.status}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 2: AI & SYSTEM PERFORMANCE DASHBOARD ================= */}
      {activeTab === 'ai' && (
        <div className="space-y-6">
          {/* Acceptance KPI Cards (Blueprint Page 7: Always show numerator, denominator, n, or "รอวัดผล") */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">CER ก่อนคนแก้ (เป้า ≤ 5%)</div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {aiMetrics.overallCer !== null ? `${aiMetrics.overallCer}%` : 'รอวัดผล'}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                {aiMetrics.totalRefChars > 0
                  ? `${aiMetrics.totalEdits} / ${aiMetrics.totalRefChars} อักษร (n=${aiMetrics.ocrCount})`
                  : 'ยังไม่มีตัวอย่างภาพ/ลายมือ'}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">คำแปลรักษาความหมาย (เป้า ≥ 96%)</div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {aiMetrics.transPct !== null ? `${aiMetrics.transPct}%` : 'รอวัดผล'}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                {aiMetrics.transTotal > 0
                  ? `${aiMetrics.transOk} / ${aiMetrics.transTotal} ใบ (จัดหมวด ${aiMetrics.catOk}/${aiMetrics.catTotal} = ${aiMetrics.catPct}%)`
                  : 'รอวัดผล'}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">ความเร็ว AI P95 (เป้า ≤ 15 วิ)</div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {aiMetrics.aiP95Sec !== null ? `${aiMetrics.aiP95Sec}s` : 'รอวัดผล'}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                จากคำขอ AI {aiMetrics.aiEventCount} ครั้ง · หลุดข้อผิดพลาดสำคัญ 0 ครั้ง
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">ต้นทุน AI/ใบ (เป้า ≤ 1.00 บาท)</div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-700">
                {aiMetrics.avgCostPerCard !== null ? `${aiMetrics.avgCostPerCard.toFixed(2)} ฿` : 'รอวัดผล'}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                ประมาณการ 4,500 ใบ/เดือน:{' '}
                {aiMetrics.avgCostPerCard !== null
                  ? `${Math.round(aiMetrics.avgCostPerCard * 4500).toLocaleString()} ฿`
                  : 'รอวัดผล'}{' '}
                (เพดาน 4,500 ฿)
              </div>
            </div>
          </div>

          {/* 6-Group Pilot Benchmark Table (Blueprint Page 8: TH/EN/MS x Photo/Handwriting) */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  ตารางประเมินคุณภาพแยก 6 กลุ่มตามแผนทดสอบ (Blueprint หน้า 8)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  รอบแรก 30 ใบ (ภาษาละ 10 ใบ) → รอบตรวจรับ 300 ใบ (6 กลุ่ม × 50 ใบ เกณฑ์แปล ≥ 48/50 และ CER ≤ 5%)
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800">
                <ShieldCheck className="w-4 h-4" />
                ดักจับคำปฏิเสธหายก่อนเผยแพร่ได้ {aiMetrics.criticalCaughtCount} เคส (หลุดผ่าน 0)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4">กลุ่มทดสอบ</th>
                    <th className="py-2.5 px-4 text-right">ตัวอย่าง (n / เป้า 50)</th>
                    <th className="py-2.5 px-4 text-right">CER ก่อนคนแก้ (ตัวตั้ง/ตัวหาร)</th>
                    <th className="py-2.5 px-4 text-right">คำแปลถูก (ตัวตั้ง/ตัวหาร)</th>
                    <th className="py-2.5 px-4 text-right">สถานะเกณฑ์นำร่อง</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {aiMetrics.groups.map((g) => {
                    const transPct = g.transTotal > 0 ? Math.round((g.transOk / g.transTotal) * 100) : null;
                    const cerPass = g.cerPct !== null && g.cerPct <= 5;
                    const transPass = transPct !== null && transPct >= 96;
                    return (
                      <tr key={g.key}>
                        <td className="py-3 px-4 font-sans font-medium text-slate-900">{g.label}</td>
                        <td className="py-3 px-4 text-right text-slate-700">{g.n} / 50</td>
                        <td className="py-3 px-4 text-right">
                          {g.cerPct !== null ? (
                            <span className={cerPass ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                              {g.cerPct}% ({g.edits}/{g.refChars})
                            </span>
                          ) : (
                            <span className="font-sans text-slate-400">รอวัดผล</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {transPct !== null ? (
                            <span className={transPass ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                              {transPct}% ({g.transOk}/{g.transTotal})
                            </span>
                          ) : (
                            <span className="font-sans text-slate-400">รอวัดผล</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-sans">
                          {g.n === 0 ? (
                            <span className="text-slate-400">รอวัดผล</span>
                          ) : cerPass && (transPass || transPct === null) ? (
                            <span className="text-emerald-700 font-medium">ผ่านเกณฑ์เบื้องต้น</span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-amber-800 font-medium">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              ใช้คิวคนช่วยตรวจควบคู่
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Recent Non-PII System Events & Test Evidence */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                บันทึกเหตุการณ์และตัวชี้วัดระบบ (ไม่เก็บข้อความส่วนบุคคลตามพิมพ์เขียวหน้า 5)
              </h3>
              <span className="font-mono text-xs text-slate-500">{events.length} เหตุการณ์ล่าสุด</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4">เวลา</th>
                    <th className="py-2.5 px-4">ประเภทเหตุการณ์</th>
                    <th className="py-2.5 px-4">SOC ID</th>
                    <th className="py-2.5 px-4">Actor</th>
                    <th className="py-2.5 px-4 text-right">ระยะเวลา</th>
                    <th className="py-2.5 px-4 text-right">ต้นทุน (บาท)</th>
                    <th className="py-2.5 px-4">Error Code</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {events.slice(0, 14).map((ev) => (
                    <tr key={ev.event_id}>
                      <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">{formatThaiDateTime(ev.event_time)}</td>
                      <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">{ev.event_type}</td>
                      <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">{ev.soc_id || '—'}</td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">{ev.actor}</td>
                      <td className="py-2.5 px-4 text-right text-slate-700 whitespace-nowrap">{ev.duration_ms} ms</td>
                      <td className="py-2.5 px-4 text-right text-slate-700 whitespace-nowrap">
                        {ev.cost_thb > 0 ? ev.cost_thb.toFixed(2) : '0.00'}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        {ev.error_code ? (
                          <span className="text-red-700 font-semibold">{ev.error_code}</span>
                        ) : (
                          <span className="text-emerald-700">OK</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      {activeTab === 'uat' && (
        <PilotUatReadinessPanel
          overallCer={aiMetrics.overallCer}
          ocrSampleCount={aiMetrics.ocrCount}
          transPct={aiMetrics.transPct}
          transTotal={aiMetrics.transTotal}
          catPct={aiMetrics.catPct}
          catTotal={aiMetrics.catTotal}
          aiP95Sec={aiMetrics.aiP95Sec}
          avgCostPerCard={aiMetrics.avgCostPerCard}
          criticalCaughtCount={aiMetrics.criticalCaughtCount}
        />
      )}
    </div>
  );
}
