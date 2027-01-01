import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Mail,
  Play,
  Plus,
  Printer,
  RefreshCw,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useSocStore } from '../context/SocStore';
import { useUiLanguage } from '../lib/i18n';
import type { ReportCadence } from '../types/soc';
import { apiUrl, fetchApiHealth, getApiHeaders } from '../lib/api';
import { computeReportApprovalHash, formatThaiDateTime } from '../lib/cer';

interface WorkerJobDto {
  job_id: string;
  job_type: string;
  soc_id?: string;
  site_id: string;
  status: string;
  attempts: number;
  max_attempts: number;
  duration_ms?: number;
  last_error?: string;
  created_at: string;
}

interface WorkerHealthState {
  ai_configured?: boolean;
  passcode_required?: boolean;
  database?: { configured: boolean; connected: boolean; latency_ms?: number };
  storage?: { backend: string };
  worker?: { embedded: boolean; running: boolean; queue: Record<string, number> };
  integrations?: { sheets_configured: boolean; email_configured: boolean; email_sending_enabled: boolean };
}

export default function AdminReportsPage() {
  const { uiLang, t } = useUiLanguage();
  const {
    cards,
    actions,
    reports,
    recipients,
    activeUser,
    storageMode,
    isSheetsDownSimulated,
    setIsSheetsDownSimulated,
    getLocationLabel,
    createReportDraft,
    updateReportDraft,
    approveReport,
    sendReport,
    cancelReport,
    retryAllPendingSync,
  } = useSocStore();

  const [tab, setTab] = useState<'reports' | 'sheets' | 'worker'>('reports');
  const [selectedReportId, setSelectedReportId] = useState<string>(reports[0]?.report_id || '');
  const [newCadence, setNewCadence] = useState<ReportCadence>('Daily');
  const [newRecipientInput, setNewRecipientInput] = useState('');
  const [banner, setBanner] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);
  const [workerHealth, setWorkerHealth] = useState<WorkerHealthState | null>(null);
  const [workerJobs, setWorkerJobs] = useState<WorkerJobDto[]>([]);
  const [workerQueue, setWorkerQueue] = useState<Record<string, number>>({
    queued: 0,
    processing: 0,
    completed: 0,
    dead_letter: 0,
  });
  const [workerBusy, setWorkerBusy] = useState(false);

  const actorHeaders = useMemo(
    () => getApiHeaders({ id: activeUser.id, name: activeUser.name, role: activeUser.role, siteId: activeUser.siteId }),
    [activeUser.id, activeUser.name, activeUser.role, activeUser.siteId]
  );

  const loadWorkerStatus = async () => {
    setWorkerBusy(true);
    try {
      const health = (await fetchApiHealth()) as WorkerHealthState | null;
      if (health) setWorkerHealth(health);
      if (storageMode === 'postgres') {
        const res = await fetch(apiUrl('/api/jobs'), { headers: actorHeaders, credentials: 'include' });
        if (res.ok) {
          const data = await res.json();
          if (data.queue) setWorkerQueue(data.queue);
          if (Array.isArray(data.jobs)) setWorkerJobs(data.jobs);
        }
      }
    } finally {
      setWorkerBusy(false);
    }
  };

  useEffect(() => {
    void fetchApiHealth().then((health) => {
      if (health) setWorkerHealth(health as WorkerHealthState);
    });
  }, []);

  useEffect(() => {
    if (tab === 'worker') {
      void loadWorkerStatus();
    }
  }, [tab, storageMode, activeUser.id]);

  const handleOpenServerPreview = async () => {
    if (!currentReport || storageMode !== 'postgres') return;
    try {
      const res = await fetch(
        apiUrl(`/api/reports/${encodeURIComponent(currentReport.report_id)}/preview?lang=${encodeURIComponent(uiLang)}`),
        {
          headers: actorHeaders,
          credentials: 'include',
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setBanner({ type: 'error', text: err.error || 'ไม่สามารถเปิดตัวอย่าง HTML จากเซิร์ฟเวอร์ได้' });
        return;
      }
      const html = await res.text();
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch {
      setBanner({ type: 'error', text: 'เชื่อมต่อบริการตัวอย่างรายงานไม่สำเร็จ' });
    }
  };

  const handleProcessNextJob = async () => {
    setWorkerBusy(true);
    try {
      const res = await fetch(apiUrl('/api/jobs/process-now'), {
        method: 'POST',
        headers: actorHeaders,
        credentials: 'include',
      });
      const data = await res.json();
      setBanner({
        type: data.processed ? 'success' : 'warning',
        text: data.processed
          ? `รันงาน ${data.jobId} สำเร็จ (สถานะ: ${data.status})`
          : 'ไม่มีงานค้างในคิวขณะนี้',
      });
      await loadWorkerStatus();
    } finally {
      setWorkerBusy(false);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    const res = await fetch(apiUrl(`/api/jobs/${encodeURIComponent(jobId)}/retry`), {
      method: 'POST',
      headers: actorHeaders,
      credentials: 'include',
    });
    if (res.ok) {
      setBanner({ type: 'success', text: `ส่งงาน ${jobId} กลับเข้าคิวเพื่อลองใหม่แล้ว` });
      await loadWorkerStatus();
    }
  };

  const approvedCards = useMemo(
    () =>
      cards.filter((c) => {
        if (c.status !== '06_approved' && c.status !== '07_report_approved') return false;
        if (activeUser.siteId !== 'ALL' && c.site_id !== activeUser.siteId) return false;
        return true;
      }),
    [cards, activeUser]
  );

  const currentReport = useMemo(
    () => reports.find((r) => r.report_id === selectedReportId) || reports[0] || null,
    [reports, selectedReportId]
  );

  const canManage = activeUser.role === 'sshe_admin' || activeUser.role === 'sshe_reviewer';

  if (activeUser.role === 'crew' || activeUser.role === 'it_settings') {
    return (
      <div className="max-w-3xl bg-white border border-slate-200 rounded-lg p-6">
        <h2 className="text-base font-semibold text-slate-900">สิทธิ์เข้าถึงถูกจำกัด</h2>
        <p className="mt-1.5 text-sm text-slate-600">
          หน้ารายงานและการอนุมัติส่งอีเมลสงวนไว้สำหรับ SSHE Admin / Reviewer และผู้บริหารเท่านั้น
        </p>
      </div>
    );
  }

  const handleCreateReport = () => {
    const defaultIds = approvedCards.slice(0, newCadence === 'Daily' ? 5 : 10).map((c) => c.soc_id);
    const defaultEmails = recipients
      .filter((r) => r.cadences.includes(newCadence))
      .map((r) => r.email);
    const periodLabel =
      newCadence === 'Daily'
        ? '26 ธ.ค. 2569 (ส่งต่อกะ 18:00 น.)'
        : newCadence === 'Weekly'
        ? 'สัปดาห์ที่ 52 (สรุปปัญหาซ้ำ)'
        : 'ธันวาคม 2569 (แนวโน้มและสัดส่วนปิดงาน)';
    const created = createReportDraft(
      newCadence,
      periodLabel,
      defaultIds,
      newCadence === 'Daily'
        ? 'สรุปรายการเร่งด่วนสำหรับส่งต่อกะถัดไป'
        : newCadence === 'Weekly'
        ? 'สรุปประเด็นซ้ำประจำสัปดาห์และงานค้างที่เกินกำหนด'
        : 'สรุปแนวโน้ม SSHE รายเดือนและอัตราปิดงานแก้ไข',
      defaultEmails.length > 0 ? defaultEmails : ['oim.rigalpha@offshore-ops.example']
    );
    setSelectedReportId(created.report_id);
    setBanner({ type: 'success', text: `สร้างร่างรายงาน ${created.report_id} (${newCadence}) แล้ว — กรุณาตรวจฉบับจริงและอนุมัติก่อนส่ง` });
  };

  const handleApproveReport = () => {
    if (!currentReport) return;
    const res = approveReport(currentReport.report_id);
    if (!res.ok) {
      setBanner({ type: 'error', text: res.error || 'อนุมัติไม่สำเร็จ' });
    } else {
      setBanner({
        type: 'success',
        text: `อนุมัติรายงาน ${currentReport.report_id} รุ่น v${currentReport.report_version} แล้ว (ล็อก Hash เนื้อหาและรายชื่อผู้รับ — หากแก้ไขภายหลังจะต้องอนุมัติใหม่ตามเกณฑ์ T04)`,
      });
    }
  };

  const handleSendReport = () => {
    if (!currentReport) return;
    const res = sendReport(currentReport.report_id);
    if (!res.ok) {
      setBanner({ type: 'error', text: res.error || 'ไม่สามารถส่งรายงานได้' });
    } else {
      setBanner({
        type: 'success',
        text: `ส่งรายงาน ${currentReport.report_id} ไปยังผู้ให้บริการอีเมลเรียบร้อย (แยกสถานะ "ผู้ให้บริการรับงานแล้ว" จาก "ผู้รับได้รับจริง")`,
      });
    }
  };

  const handleAddRecipientToReport = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentReport || !newRecipientInput.trim()) return;
    const email = newRecipientInput.trim();
    if (currentReport.recipient_list.includes(email)) return;
    const wasApproved = currentReport.status === 'Approved';
    updateReportDraft(currentReport.report_id, {
      recipient_list: [...currentReport.recipient_list, email],
    });
    setNewRecipientInput('');
    if (wasApproved) {
      setBanner({
        type: 'warning',
        text: 'เกณฑ์ T04 ทำงาน: มีการเพิ่มผู้รับหลังอนุมัติ ระบบยกเลิกสถานะอนุมัติเดิมและปรับรุ่นรายงานเป็นฉบับใหม่ ต้องอนุมัติซ้ำก่อนส่ง!',
      });
    }
  };

  const handleRetrySync = () => {
    const res = retryAllPendingSync();
    setBanner({
      type: res.failed > 0 ? 'warning' : 'success',
      text: `ผลการซิงก์ Google Sheets: สำเร็จ ${res.synced} ใบ · ค้างลองใหม่ ${res.failed} ใบ`,
    });
  };

  const currentHash = currentReport
    ? computeReportApprovalHash({
        cadence: currentReport.cadence,
        period_label: currentReport.period_label,
        included_soc_ids: currentReport.included_soc_ids,
        recipient_list: currentReport.recipient_list,
        summary_note: currentReport.summary_note,
        include_pdf_attachment: currentReport.include_pdf_attachment,
      })
    : '';

  const pendingSyncCount = approvedCards.filter((c) => c.sync_status !== 'synced').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{t.pages.adminReports.title}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{t.pages.adminReports.subtitle}</p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('reports')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              tab === 'reports' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            {t.pages.adminReports.tabReports} ({reports.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('sheets')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              tab === 'sheets' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            {t.pages.adminReports.tabSheets} {pendingSyncCount > 0 ? `(${pendingSyncCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setTab('worker')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              tab === 'worker' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            {t.pages.adminReports.tabWorker}
          </button>
        </div>
      </div>

      {workerHealth &&
        (!workerHealth.integrations?.email_configured || !workerHealth.integrations?.email_sending_enabled) &&
        tab === 'reports' && (
          <div className="rounded-lg bg-amber-50 border border-amber-300 px-4 py-3 text-xs text-amber-950 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>{t.pages.adminReports.stagedEmailWarning}</span>
          </div>
        )}

      {banner && (
        <div
          className={`rounded-lg px-4 py-3 text-xs border ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : banner.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-950'
              : 'bg-red-50 border-red-200 text-red-950'
          }`}
        >
          {banner.text}
        </div>
      )}

      {tab === 'reports' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Report List & New Draft Creator */}
          <div className="lg:col-span-4 space-y-4">
            {canManage && (
              <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="text-xs font-semibold text-slate-900">{t.pages.adminReports.createDraftHeading}</div>
                <div className="flex items-center gap-2">
                  <select
                    value={newCadence}
                    onChange={(e) => setNewCadence(e.target.value as ReportCadence)}
                    className="flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                  >
                    <option value="Daily">รายวัน (เน้นส่งต่อกะ)</option>
                    <option value="Weekly">รายสัปดาห์ (เน้นปัญหาซ้ำ)</option>
                    <option value="Monthly">รายเดือน (แนวโน้ม/ปิดงาน)</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleCreateReport}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-[#005CA9] text-white text-xs font-medium hover:bg-[#004A88] whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t.pages.adminReports.createDraftBtn}
                  </button>
                </div>
              </div>
            )}

            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-900">
                {t.pages.adminReports.allReportsHeading} ({reports.length})
              </div>
              <div className="divide-y divide-slate-100">
                {reports.map((r) => {
                  const active = currentReport?.report_id === r.report_id;
                  return (
                    <button
                      key={r.report_id}
                      type="button"
                      onClick={() => setSelectedReportId(r.report_id)}
                      className={`w-full text-left px-4 py-3.5 transition-colors ${
                        active ? 'bg-slate-100/90' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-900">
                          {r.report_id} · v{r.report_version}
                        </span>
                        <span
                          className={`text-[11px] font-semibold ${
                            r.status === 'Sent'
                              ? 'text-emerald-700'
                              : r.status === 'Approved'
                              ? 'text-[#005CA9]'
                              : r.status === 'Cancelled'
                              ? 'text-red-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {r.status}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-slate-700">{r.cadence} — {r.period_label}</div>
                      <div className="mt-1 text-[11px] text-slate-500">
                        {r.included_soc_ids.length} บัตร · {r.recipient_list.length} ผู้รับ
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right: Live Report Preview + Approval Controls */}
          {currentReport && (
            <div className="lg:col-span-8 space-y-5">
              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-base font-bold text-[#005CA9]">{currentReport.report_id}</span>
                      <span className="text-slate-300">·</span>
                      <span className="text-xs font-semibold text-slate-700">
                        รุ่น v{currentReport.report_version} ({currentReport.cadence})
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="text-xs font-semibold text-slate-900">สถานะ: {currentReport.status}</span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      ช่วงข้อมูล: {currentReport.period_label} · Fingerprint: <span className="font-mono">{currentHash}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {storageMode === 'postgres' && (
                      <button
                        type="button"
                        onClick={() => void handleOpenServerPreview()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        ตัวอย่าง HTML (Server)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      พิมพ์ / ส่งออก PDF
                    </button>
                  </div>
                </div>

                {/* Editable Report Config (triggers T04 re-approval if edited after approval!) */}
                {currentReport.status !== 'Sent' && currentReport.status !== 'Cancelled' && canManage && (
                  <div className="space-y-4 bg-slate-50 border border-slate-200 rounded-lg p-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        หมายเหตุสรุปรายงาน (การแก้ไขหลังอนุมัติจะบังคับอนุมัติซ้ำตามเกณฑ์ T04)
                      </label>
                      <textarea
                        rows={2}
                        value={currentReport.summary_note}
                        onChange={(e) => {
                          const wasApproved = currentReport.status === 'Approved';
                          updateReportDraft(currentReport.report_id, { summary_note: e.target.value });
                          if (wasApproved) {
                            setBanner({
                              type: 'warning',
                              text: 'เกณฑ์ T04 ทำงาน: แก้ไขเนื้อหารายงานหลังอนุมัติ — ระบบยกเลิกการอนุมัติเดิมและปรับรุ่นเป็นฉบับใหม่ ต้องอนุมัติซ้ำก่อนส่ง',
                            });
                          }
                        }}
                        className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={currentReport.include_pdf_attachment}
                          onChange={(e) => {
                            const wasApproved = currentReport.status === 'Approved';
                            updateReportDraft(currentReport.report_id, { include_pdf_attachment: e.target.checked });
                            if (wasApproved) {
                              setBanner({
                                type: 'warning',
                                text: 'เกณฑ์ T04 ทำงาน: เปลี่ยนสถานะไฟล์แนบ PDF หลังอนุมัติ — ต้องอนุมัติรายงานใหม่ก่อนส่ง',
                              });
                            }
                          }}
                        />
                        <span>แนบไฟล์รายงานฉบับ PDF ทางการ ({currentReport.report_id}_v{currentReport.report_version}.pdf)</span>
                      </label>
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-slate-700">
                        รายชื่อผู้รับอีเมล ({currentReport.recipient_list.length})
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                        {currentReport.recipient_list.map((email) => (
                          <span key={email} className="inline-flex items-center gap-1.5 font-mono text-slate-700">
                            {email}
                            <button
                              type="button"
                              onClick={() => {
                                const wasApproved = currentReport.status === 'Approved';
                                updateReportDraft(currentReport.report_id, {
                                  recipient_list: currentReport.recipient_list.filter((x) => x !== email),
                                });
                                if (wasApproved) {
                                  setBanner({
                                    type: 'warning',
                                    text: 'เกณฑ์ T04 ทำงาน: แก้ไขรายชื่อผู้รับหลังอนุมัติ — ระบบบังคับอนุมัติซ้ำก่อนส่ง',
                                  });
                                }
                              }}
                              className="text-red-600 hover:text-red-800"
                              aria-label={`ลบ ${email}`}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                      <form onSubmit={handleAddRecipientToReport} className="flex items-center gap-2 pt-1">
                        <input
                          type="email"
                          value={newRecipientInput}
                          onChange={(e) => setNewRecipientInput(e.target.value)}
                          placeholder="เพิ่มอีเมลผู้รับ (ทดสอบ T04 เปลี่ยนผู้รับหลังอนุมัติ)..."
                          className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                        />
                        <button
                          type="submit"
                          className="px-3 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                        >
                          เพิ่มผู้รับ
                        </button>
                      </form>
                    </div>
                  </div>
                )}

                {/* Formal HTML Report Preview */}
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="bg-[#005CA9] text-white px-5 py-3.5 flex items-center justify-between">
                    <div>
                      <div className="text-xs font-semibold">
                        OFFSHORE SSHE — {currentReport.cadence.toUpperCase()} SOC REPORT
                      </div>
                      <div className="text-[11px] text-slate-300 mt-0.5">
                        {currentReport.site_id} · {currentReport.period_label} · Version v{currentReport.report_version}
                      </div>
                    </div>
                    <span className="font-mono text-xs text-amber-300">{currentReport.report_id}</span>
                  </div>

                  <div className="p-5 space-y-4 bg-white">
                    <p className="text-xs text-slate-700 leading-relaxed">{currentReport.summary_note}</p>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                            <th className="py-2 pr-3">SOC ID</th>
                            <th className="py-2 pr-3">Shift / Area</th>
                            <th className="py-2 pr-3">Category / Risk</th>
                            <th className="py-2">Approved English Observation</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {currentReport.included_soc_ids.map((id) => {
                            const c = cards.find((x) => x.soc_id === id);
                            if (!c) return null;
                            return (
                              <tr key={id}>
                                <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900 whitespace-nowrap align-top">
                                  {c.soc_id}
                                </td>
                                <td className="py-2.5 pr-3 text-slate-600 align-top whitespace-nowrap">
                                  {c.shift} · {c.location_id}
                                </td>
                                <td className="py-2.5 pr-3 align-top whitespace-nowrap">
                                  <div className="text-slate-800">{c.category || '—'}</div>
                                  <div
                                    className={`text-[11px] font-semibold ${
                                      c.severity === 'Critical' || c.severity === 'High'
                                        ? 'text-red-700'
                                        : 'text-slate-500'
                                    }`}
                                  >
                                    {c.severity}
                                  </div>
                                </td>
                                <td className="py-2.5 text-slate-800 align-top leading-relaxed">
                                  {c.approved_en || c.translation_draft}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {currentReport.status === 'Sent' && (
                      <div className="pt-3 border-t border-slate-100 text-[11px] text-emerald-800 flex flex-wrap items-center justify-between gap-2">
                        <span>
                          อนุมัติโดย: {currentReport.approved_by} ({formatThaiDateTime(currentReport.approved_at)})
                        </span>
                        <span className="font-mono">
                          Provider ID: {currentReport.provider_id} · สถานะ: {currentReport.provider_status}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Approval & Send Action Bar */}
                {canManage && currentReport.status !== 'Sent' && currentReport.status !== 'Cancelled' && (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => cancelReport(currentReport.report_id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-600 hover:text-red-700 hover:border-red-200 whitespace-nowrap"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      ยกเลิกการส่ง
                    </button>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={handleApproveReport}
                        disabled={currentReport.status === 'Approved'}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#005CA9] text-white text-xs font-semibold hover:bg-[#004A88] disabled:opacity-45 whitespace-nowrap"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        {currentReport.status === 'Approved' ? 'อนุมัติฉบับนี้แล้ว' : 'อนุมัติรายงานและรายชื่อผู้รับ'}
                      </button>

                      <button
                        type="button"
                        onClick={handleSendReport}
                        disabled={currentReport.status !== 'Approved'}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D95D18] text-white text-xs font-semibold hover:bg-[#BF4E10] disabled:opacity-40 whitespace-nowrap"
                      >
                        <Send className="w-3.5 h-3.5" />
                        ยืนยันส่งอีเมล
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'sheets' && (
        <div className="space-y-6">
          {/* Sheets Resilience Controls (Blueprint Page 6) */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-semibold text-slate-900">
                ตัวเชื่อมซิงก์ Google Sheets (ปลายทางรองจากฐานหลัก PostgreSQL)
              </div>
              <p className="text-xs text-slate-500">
                ตรวจสอบ <span className="font-mono">soc_id</span> และรุ่นข้อมูลก่อนเขียนทุกครั้งเพื่อกันแถวซ้ำ · หากชีตล่มจะพักคิวในฐานหลักและลองซ้ำแบบเว้นระยะ
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isSheetsDownSimulated}
                  onChange={(e) => setIsSheetsDownSimulated(e.target.checked)}
                />
                <span>จำลองชีตปลายทางล่ม</span>
              </label>
              <button
                type="button"
                onClick={handleRetrySync}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#005CA9] text-white text-xs font-semibold hover:bg-[#004A88] whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                ซิงก์รายการค้าง ({pendingSyncCount})
              </button>
            </div>
          </div>

          {/* Tab 1: SOC_Approved */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900">
                แท็บ <span className="font-mono">SOC_Approved</span> — 1 แถวต่อ 1 รหัสบัตร ({approvedCards.length} แถว)
              </h3>
              <span className="text-[11px] text-slate-500">Single Source of Truth ยอดตรงกับ Dashboard</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-3">SOC ID</th>
                    <th className="py-2.5 px-3">วันรายงาน / กะ</th>
                    <th className="py-2.5 px-3">พื้นที่</th>
                    <th className="py-2.5 px-3">ภาษา</th>
                    <th className="py-2.5 px-3">ข้อสังเกตภาษาอังกฤษ (Approved)</th>
                    <th className="py-2.5 px-3">หมวด / รุ่น</th>
                    <th className="py-2.5 px-3">สถานะซิงก์</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {approvedCards.map((c) => (
                    <tr key={c.soc_id} className="hover:bg-slate-50/60">
                      <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">{c.soc_id}</td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {c.report_date} · {c.shift}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{getLocationLabel(c.location_id)}</td>
                      <td className="py-2.5 px-3 font-mono uppercase text-slate-600">{c.language}</td>
                      <td className="py-2.5 px-3 text-slate-800 max-w-md">{c.approved_en}</td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-slate-700">
                        {c.category} · <span className="font-mono">r{c.revision}</span>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {c.sync_status === 'synced' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            ซิงก์แล้ว
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            รอซิงก์ซ้ำ ({c.sync_attempts})
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Tab 2: Actions */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900">
                แท็บ <span className="font-mono">Actions</span> — 1 แถวต่อรหัสงาน เชื่อมกลับด้วย <span className="font-mono">SOC ID</span> ({actions.length} งาน)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-3">Action ID</th>
                    <th className="py-2.5 px-3">SOC ID</th>
                    <th className="py-2.5 px-3">รายละเอียดงานแก้ไข</th>
                    <th className="py-2.5 px-3">ผู้รับผิดชอบ</th>
                    <th className="py-2.5 px-3">กำหนดเสร็จ</th>
                    <th className="py-2.5 px-3">สถานะ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {actions.map((a) => (
                    <tr key={a.action_id}>
                      <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">{a.action_id}</td>
                      <td className="py-2.5 px-3 font-mono text-[#005CA9] whitespace-nowrap">{a.soc_id}</td>
                      <td className="py-2.5 px-3 text-slate-800">{a.description}</td>
                      <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{a.owner}</td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">{a.due_date}</td>
                      <td className="py-2.5 px-3 whitespace-nowrap font-medium text-slate-800">{a.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'worker' && (
        <div className="space-y-6">
          {/* Live Cloud Integrations Status Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              {
                label: 'PostgreSQL DB',
                ok: Boolean(workerHealth?.database?.connected),
                detail: workerHealth?.database?.connected
                  ? `เชื่อมต่อแล้ว (${workerHealth.database.latency_ms ?? 0}ms)`
                  : 'ยังไม่เชื่อมต่อ',
              },
              {
                label: 'Gemini AI OCR/Trans',
                ok: Boolean(workerHealth?.ai_configured),
                detail: workerHealth?.ai_configured ? 'พร้อมใช้งาน (API Key ตั้งแล้ว)' : 'รอใส่ GEMINI_API_KEY',
              },
              {
                label: 'Private File Storage',
                ok: true,
                detail: workerHealth?.storage?.backend === 's3' ? 'S3 / R2 Bucket' : 'Private Local Disk',
              },
              {
                label: 'Google Sheets v4',
                ok: Boolean(workerHealth?.integrations?.sheets_configured),
                detail: workerHealth?.integrations?.sheets_configured ? 'เชื่อมต่อ Service Account แล้ว' : 'โหมดจำลอง (รอ GOOGLE_SHEETS_ID)',
              },
              {
                label: 'Email Dispatch',
                ok: Boolean(workerHealth?.integrations?.email_configured && workerHealth?.integrations?.email_sending_enabled),
                detail: workerHealth?.integrations?.email_sending_enabled
                  ? 'เปิดส่งจริง (Resend)'
                  : 'ปิดส่งจริง (Staging Guard)',
              },
            ].map((item) => (
              <div key={item.label} className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900">{item.label}</span>
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      item.ok ? 'bg-emerald-500' : 'bg-amber-400'
                    }`}
                  />
                </div>
                <p className="text-[11px] text-slate-500">{item.detail}</p>
              </div>
            ))}
          </div>

          {/* Queue Controls & Stats */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-6 text-xs">
              <div>
                <span className="text-slate-500">รอประมวลผล (Queued): </span>
                <span className="font-mono font-bold text-slate-900">{workerQueue.queued ?? 0}</span>
              </div>
              <div>
                <span className="text-slate-500">กำลังทำ (Processing): </span>
                <span className="font-mono font-bold text-blue-700">{workerQueue.processing ?? 0}</span>
              </div>
              <div>
                <span className="text-slate-500">สำเร็จ (Completed): </span>
                <span className="font-mono font-bold text-emerald-700">{workerQueue.completed ?? 0}</span>
              </div>
              <div>
                <span className="text-slate-500">ตกค้าง (Dead Letter): </span>
                <span className="font-mono font-bold text-red-700">{workerQueue.dead_letter ?? 0}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={workerBusy}
                onClick={() => void loadWorkerStatus()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${workerBusy ? 'animate-spin' : ''}`} />
                รีเฟรช
              </button>
              {canManage && storageMode === 'postgres' && (
                <button
                  type="button"
                  disabled={workerBusy}
                  onClick={() => void handleProcessNextJob()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#005CA9] text-white text-xs font-semibold hover:bg-[#004A88] disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  รันงานถัดไปทันที
                </button>
              )}
            </div>
          </div>

          {/* Recent Background Jobs Table */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900">
                รายการคิวงานเบื้องหลัง PostgreSQL ({workerJobs.length} งานล่าสุด)
              </h3>
            </div>
            {workerJobs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                {storageMode === 'postgres'
                  ? 'ยังไม่มีรายการงานในคิว'
                  : 'คิวงานเบื้องหลังจะเปิดใช้งานเมื่อเชื่อมต่อฐานข้อมูล PostgreSQL'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                      <th className="py-2.5 px-4">Job ID</th>
                      <th className="py-2.5 px-4">ประเภทงาน</th>
                      <th className="py-2.5 px-4">SOC ID</th>
                      <th className="py-2.5 px-4">สถานะ / ลองซ้ำ</th>
                      <th className="py-2.5 px-4">ระยะเวลา</th>
                      <th className="py-2.5 px-4">หมายเหตุ / Error</th>
                      <th className="py-2.5 px-4 text-right">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {workerJobs.map((j) => (
                      <tr key={j.job_id}>
                        <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">{j.job_id}</td>
                        <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">{j.job_type}</td>
                        <td className="py-2.5 px-4 font-mono text-[#005CA9] whitespace-nowrap">{j.soc_id || '—'}</td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              j.status === 'completed'
                                ? 'text-emerald-700'
                                : j.status === 'dead_letter' || j.status === 'failed'
                                ? 'text-red-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {j.status}
                          </span>{' '}
                          <span className="font-mono text-slate-500">
                            ({j.attempts}/{j.max_attempts})
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {j.duration_ms !== undefined ? `${j.duration_ms} ms` : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 max-w-xs truncate">{j.last_error || 'OK'}</td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          {canManage && (j.status === 'dead_letter' || j.status === 'failed') && (
                            <button
                              type="button"
                              onClick={() => void handleRetryJob(j.job_id)}
                              className="text-[#D95D18] font-semibold hover:underline"
                            >
                              ลองใหม่
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
