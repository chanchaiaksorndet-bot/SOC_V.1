import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useSocStore } from '../../context/SocStore';
import { apiUrl, fetchApiHealth, getApiHeaders, type ApiHealthInfo } from '../../lib/api';
import { evaluatePilotReadiness, type GateStatus } from '../../lib/uatReadiness';
import { downloadRowsCsv } from './realtimeTypes';

interface DrCheckResponse {
  passed: boolean;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
  counts?: {
    cards: number;
    revisions: number;
    actions: number;
    reports: number;
  };
  checked_at?: string;
}

interface PilotUatReadinessPanelProps {
  overallCer: number | null;
  ocrSampleCount: number;
  transPct: number | null;
  transTotal: number;
  catPct: number | null;
  catTotal: number;
  aiP95Sec: number | null;
  avgCostPerCard: number | null;
  criticalCaughtCount: number;
}

function statusPill(status: GateStatus) {
  if (status === 'pass') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-semibold">
        <CheckCircle2 className="w-3 h-3" />
        PASS
      </span>
    );
  }
  if (status === 'fail') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-red-800 text-[11px] font-semibold">
        <XCircle className="w-3 h-3" />
        FAIL
      </span>
    );
  }
  if (status === 'warn') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-semibold">
        <AlertTriangle className="w-3 h-3" />
        CAUTION
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold">
      <Clock className="w-3 h-3" />
      PENDING
    </span>
  );
}

export function PilotUatReadinessPanel(props: PilotUatReadinessPanelProps) {
  const { activeUser, storageMode } = useSocStore();
  const [health, setHealth] = useState<ApiHealthInfo | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [drResult, setDrResult] = useState<DrCheckResponse | null>(null);
  const [drLoading, setDrLoading] = useState(false);
  const [drError, setDrError] = useState('');

  const loadHealth = useCallback(async () => {
    setHealthLoading(true);
    const info = await fetchApiHealth();
    setHealth(info);
    setHealthLoading(false);
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  const canRunDrCheck = activeUser.role === 'sshe_admin' || activeUser.role === 'it_settings';

  const handleRunDrCheck = async () => {
    if (!canRunDrCheck) return;
    setDrLoading(true);
    setDrError('');
    try {
      const headers = getApiHeaders({
        id: activeUser.id,
        name: activeUser.name,
        role: activeUser.role,
        siteId: activeUser.siteId,
      });
      const res = await fetch(apiUrl('/api/telemetry/dr-check'), {
        headers,
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok) {
        setDrError(data.error || `ไม่สามารถรัน T06 DR Check ได้ (HTTP ${res.status})`);
      } else {
        setDrResult(data as DrCheckResponse);
      }
    } catch {
      setDrError('ไม่สามารถเชื่อมต่อ API สำหรับ T06 DR Check ได้');
    } finally {
      setDrLoading(false);
    }
  };

  const readiness = useMemo(
    () =>
      evaluatePilotReadiness({
        overallCer: props.overallCer,
        ocrSampleCount: props.ocrSampleCount,
        transPct: props.transPct,
        transTotal: props.transTotal,
        catPct: props.catPct,
        catTotal: props.catTotal,
        aiP95Sec: props.aiP95Sec,
        avgCostPerCard: props.avgCostPerCard,
        criticalCaughtCount: props.criticalCaughtCount,
        dbConnected: Boolean(health?.database?.connected),
        redisConnected: Boolean(health?.redis?.connected),
        aiConfigured: Boolean(health?.ai_configured),
        jwtSecretConfigured: Boolean(health?.auth?.jwt_secret_configured),
        drCheckPassed: drResult ? drResult.passed : null,
      }),
    [props, health, drResult]
  );

  const handleExportSignoff = () => {
    const today = new Date().toISOString().slice(0, 10);
    downloadRowsCsv(
      `smart-soc-pilot-uat-readiness-${today}.csv`,
      readiness.gates.map((g) => ({
        Gate_ID: g.id,
        Gate_Name: g.titleTh,
        Target: g.target,
        Actual: g.actual,
        Status: g.status.toUpperCase(),
        Notes: g.detailTh,
        Site_Scope: activeUser.siteId,
        Evaluator: activeUser.name,
        Evaluated_At: new Date().toISOString(),
      }))
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Go-Live Readiness Summary Banner */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            {readiness.verdict === 'READY' ? (
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
            ) : readiness.verdict === 'BLOCKED' ? (
              <ShieldAlert className="w-5 h-5 text-red-600" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-amber-600" />
            )}
            <h3 className="text-base font-semibold text-slate-900">
              Pilot UAT & Go-Live Readiness Scorecard
            </h3>
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                readiness.verdict === 'READY'
                  ? 'bg-emerald-100 text-emerald-800'
                  : readiness.verdict === 'BLOCKED'
                  ? 'bg-red-100 text-red-800'
                  : 'bg-amber-100 text-amber-900'
              }`}
            >
              {readiness.passedCount}/{readiness.totalGates} Gates Passed ({readiness.readinessPct}%)
            </span>
          </div>
          <p className="text-xs text-slate-500">
            ตรวจสอบความพร้อมจริงทั้งฝั่ง AI KPI (CER, Translation, Negation Guard), โครงสร้างพื้นฐาน (PostgreSQL / Redis / JWT) และ T06 DR Safety ก่อนเปิดใช้งานจริง
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadHealth()}
            disabled={healthLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${healthLoading ? 'animate-spin' : ''}`} />
            รีเฟรช Health
          </button>

          {canRunDrCheck && storageMode === 'postgres' && (
            <button
              type="button"
              onClick={() => void handleRunDrCheck()}
              disabled={drLoading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F2942] text-white text-xs font-semibold hover:bg-[#163858] disabled:opacity-50"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {drLoading ? 'กำลังตรวจ T06...' : 'รัน T06 DR Check'}
            </button>
          )}

          <button
            type="button"
            onClick={handleExportSignoff}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export UAT Sign-off CSV
          </button>
        </div>
      </div>

      {/* Live Infrastructure Telemetry Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        {[
          {
            label: 'PostgreSQL',
            ok: Boolean(health?.database?.connected),
            sub: health?.database?.connected
              ? `Connected (${health.database.latency_ms ?? 0}ms)`
              : health?.database?.configured
              ? 'Disconnected'
              : 'Demo Memory',
          },
          {
            label: 'Redis Cache',
            ok: Boolean(health?.redis?.connected),
            sub: health?.redis?.connected
              ? `Connected (${health.redis.latency_ms ?? 0}ms)`
              : 'Memory Fallback',
          },
          {
            label: 'Gemini AI',
            ok: Boolean(health?.ai_configured),
            sub: health?.ai_configured ? health.model || 'Configured' : 'Key Missing',
          },
          {
            label: 'JWT Auth',
            ok: Boolean(health?.auth?.jwt_secret_configured),
            sub: health?.auth?.required ? 'Enforced' : 'Pilot / Optional',
          },
          {
            label: 'Google Sheets',
            ok: Boolean(health?.integrations?.sheets_configured),
            sub: health?.integrations?.sheets_configured ? 'Live v4 API' : 'Staged Mode',
          },
          {
            label: 'Email Guard',
            ok: !health?.integrations?.email_sending_enabled,
            sub: health?.integrations?.email_sending_enabled ? 'LIVE SEND ON' : 'Safe (T06 Staged)',
          },
        ].map((item) => (
          <div key={item.label} className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-1 min-w-0">
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 min-w-0">
              <span className="inline-flex items-center gap-1 min-w-0 flex-1">
                <Server className="w-3 h-3 text-slate-400 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  item.ok ? 'bg-emerald-500' : 'bg-amber-400'
                }`}
              />
            </div>
            <div className="font-mono text-xs font-semibold text-slate-900 truncate">{item.sub}</div>
          </div>
        ))}
      </div>

      {/* 6 Go-Live Acceptance Gates Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h4 className="text-sm font-semibold text-slate-900">
            เกณฑ์ผ่านการทดสอบ Pilot UAT ก่อนขึ้นใช้งานจริง (6 Go-Live Gates)
          </h4>
          <span className="text-xs text-slate-500 font-mono">Site Scope: {activeUser.siteId}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">ด่านตรวจสอบ (Gate)</th>
                <th className="py-2.5 px-4">เป้าหมาย (Target)</th>
                <th className="py-2.5 px-4">ค่าที่วัดได้จริง</th>
                <th className="py-2.5 px-4">สถานะ</th>
                <th className="py-2.5 px-4">คำแนะนำ / หลักฐาน</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {readiness.gates.map((g) => (
                <tr key={g.id}>
                  <td className="py-3 px-4 font-semibold text-slate-900">{g.titleTh}</td>
                  <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">{g.target}</td>
                  <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">{g.actual}</td>
                  <td className="py-3 px-4 whitespace-nowrap">{statusPill(g.status)}</td>
                  <td className="py-3 px-4 text-slate-600">{g.detailTh}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Live T06 DR Check Output */}
      {drError && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-900">
          {drError}
        </div>
      )}

      {drResult && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-slate-900">
              ผลตรวจ T06 Disaster Recovery & Data Integrity ({drResult.passed ? 'PASSED' : 'FAILED'})
            </h4>
            {drResult.checked_at && (
              <span className="font-mono text-[11px] text-slate-500">{drResult.checked_at}</span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {drResult.checks.map((chk) => (
              <div
                key={chk.name}
                className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                  chk.passed
                    ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                    : 'bg-red-50 border-red-200 text-red-950'
                }`}
              >
                <div className="font-mono font-semibold">{chk.passed ? '✓' : '✕'} {chk.name}</div>
                <div className="mt-0.5 text-[11px] opacity-90">{chk.detail}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
