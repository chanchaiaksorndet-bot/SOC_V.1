import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FilePlus2,
  Loader2,
  Mail,
  Printer,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useSocStore } from '../../context/SocStore';
import { apiUrl, getApiHeaders, type ApiHealthInfo } from '../../lib/api';
import { computeReportApprovalHash } from '../../lib/cer';
import {
  DEFAULT_REPORT_EMAIL_CONFIG,
  computeDefaultPeriodLabel,
  openPrintableDailyReport,
  parseRecipientEmails,
  type DailyReportFilterSnapshot,
} from '../../lib/dailyReportPrint';
import { useUiLanguage } from '../../lib/i18n';
import type { SocLiveCardRow } from './realtimeTypes';

export type DailyReportModalMode = 'create' | 'save' | 'print_and_email';

interface DailyReportActionModalProps {
  mode: DailyReportModalMode | null;
  onClose: () => void;
  filters: DailyReportFilterSnapshot;
  socRows: SocLiveCardRow[];
  ptwRows: Array<Record<string, string>>;
  socPendingRows: Array<Record<string, string>>;
  auditRows: Array<Record<string, string>>;
  health: ApiHealthInfo | null;
  onCompleted: (notice: { type: 'success' | 'error'; text: string }) => void;
}

export function DailyReportActionModal({
  mode,
  onClose,
  filters,
  socRows,
  ptwRows,
  socPendingRows,
  auditRows,
  health,
  onCompleted,
}: DailyReportActionModalProps) {
  const { uiLang } = useUiLanguage();
  const {
    activeUser,
    cards,
    recipients,
    storageMode,
    createReportDraft,
    approveReport,
    sendReport,
    refreshFromServer,
    setRoute,
  } = useSocStore();

  const defaultPeriod = useMemo(
    () =>
      computeDefaultPeriodLabel({
        site: filters.site,
        shift: filters.shift,
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        selectedDate: filters.selectedDate,
      }),
    [filters.site, filters.shift, filters.dateFrom, filters.dateTo, filters.selectedDate]
  );

  const defaultRecipients = useMemo(() => {
    const matched = recipients
      .filter((r) => filters.site === 'ALL' || r.site_id === 'ALL' || r.site_id === filters.site)
      .filter((r) => r.cadences.includes('Daily'))
      .filter((r) => !r.email.toLowerCase().endsWith('@offshore-ops.example'))
      .map((r) => r.email);
    const merged = [...DEFAULT_REPORT_EMAIL_CONFIG.to, ...matched];
    return Array.from(new Set(merged)).join(', ');
  }, [recipients, filters.site]);

  const [periodLabel, setPeriodLabel] = useState(defaultPeriod);
  const [senderReplyTo, setSenderReplyTo] = useState<string>(DEFAULT_REPORT_EMAIL_CONFIG.senderReplyTo);
  const [recipientInput, setRecipientInput] = useState(defaultRecipients);
  const [ccInput, setCcInput] = useState<string>(DEFAULT_REPORT_EMAIL_CONFIG.cc.join(', '));
  const [summaryNote, setSummaryNote] = useState('');
  const [includePdfFlag, setIncludePdfFlag] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [successInfo, setSuccessInfo] = useState<{
    reportId: string;
    hash?: string;
    providerStatus?: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!mode) return;
    setPeriodLabel(defaultPeriod);
    setSenderReplyTo(DEFAULT_REPORT_EMAIL_CONFIG.senderReplyTo);
    setRecipientInput(defaultRecipients);
    setCcInput(DEFAULT_REPORT_EMAIL_CONFIG.cc.join(', '));
    setSummaryNote('');
    setIncludePdfFlag(true);
    setError('');
    setSuccessInfo(null);
  }, [mode, defaultPeriod, defaultRecipients]);

  useEffect(() => {
    if (!mode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mode, busy, onClose]);

  // Only SSHE-approved SOC cards (06_approved / 07_report_approved) satisfy report_packages contract
  const approvedCardIds = useMemo(() => {
    const approvedSet = new Set(
      cards
        .filter((c) => c.status === '06_approved' || c.status === '07_report_approved')
        .filter((c) => filters.site === 'ALL' || c.site_id === filters.site)
        .map((c) => c.soc_id)
    );
    const fromFiltered = socRows.map((r) => r.soc_id).filter((id) => approvedSet.has(id));
    if (fromFiltered.length > 0) return Array.from(new Set(fromFiltered));
    // Fallback: latest approved cards from the matching site when real-time date range has none
    return Array.from(approvedSet).slice(0, 20);
  }, [cards, socRows, filters.site]);

  const usingFallbackCards = useMemo(() => {
    const approvedSet = new Set(
      cards
        .filter((c) => c.status === '06_approved' || c.status === '07_report_approved')
        .map((c) => c.soc_id)
    );
    return socRows.filter((r) => approvedSet.has(r.soc_id)).length === 0 && approvedCardIds.length > 0;
  }, [cards, socRows, approvedCardIds]);

  const parsedRecipients = useMemo(() => parseRecipientEmails(recipientInput), [recipientInput]);
  const parsedCc = useMemo(() => parseRecipientEmails(ccInput), [ccInput]);
  const parsedReplyTo = useMemo(() => parseRecipientEmails(senderReplyTo), [senderReplyTo]);

  const previewHash = useMemo(() => {
    if (approvedCardIds.length === 0 || parsedRecipients.valid.length === 0) return '';
    return computeReportApprovalHash({
      cadence: 'Daily',
      period_label: periodLabel.trim() || defaultPeriod,
      included_soc_ids: approvedCardIds,
      recipient_list: parsedRecipients.valid,
      summary_note: summaryNote.trim(),
      include_pdf_attachment: includePdfFlag,
    });
  }, [approvedCardIds, parsedRecipients.valid, periodLabel, defaultPeriod, summaryNote, includePdfFlag]);

  if (!mode) return null;

  const emailConfigured = Boolean(health?.integrations?.email_configured);
  const emailSendingEnabled = Boolean(health?.integrations?.email_sending_enabled);
  const isLiveEmail = emailConfigured && emailSendingEnabled;

  const title =
    mode === 'create'
      ? uiLang === 'th'
        ? 'สร้างรายงานประจำวัน (Create Daily Report)'
        : uiLang === 'ja'
        ? '日報ドラフト作成 (Create Daily Report)'
        : 'Create Daily Report'
      : mode === 'save'
      ? uiLang === 'th'
        ? 'บันทึกรายงานลงฐานข้อมูล (Save to Database)'
        : uiLang === 'ja'
        ? 'データベースへ保存 (Save to Database)'
        : 'Save Report to Database'
      : uiLang === 'th'
      ? 'พิมพ์ PDF และส่งอีเมลรายงาน (Print to PDF & Send Email)'
      : uiLang === 'ja'
      ? 'PDF印刷・メール配信 (Print to PDF & Send Email)'
      : 'Print to PDF & Send Email';

  const HeaderIcon = mode === 'save' ? Database : mode === 'print_and_email' ? Mail : FilePlus2;

  const handleOpenPrintPreview = (reportId?: string, hash?: string, statusLabel?: string) => {
    const printRes = openPrintableDailyReport({
      reportId,
      periodLabel: periodLabel.trim() || defaultPeriod,
      generatedBy: activeUser.name,
      summaryNote: summaryNote.trim(),
      approvalHash: hash,
      statusLabel,
      senderReplyTo: parsedReplyTo.valid[0] || undefined,
      recipientList: parsedRecipients.valid,
      ccList: parsedCc.valid,
      lang: uiLang,
      filters,
      socRows,
      ptwRows,
      socPendingRows,
      auditRows,
    });
    if (!printRes.ok) {
      setError(printRes.error);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const trimmedPeriod = periodLabel.trim();
    if (trimmedPeriod.length < 2) {
      setError('กรุณาระบุชื่อรอบรายงาน (อย่างน้อย 2 ตัวอักษร)');
      return;
    }
    if (senderReplyTo.trim() && (parsedReplyTo.invalid.length > 0 || parsedReplyTo.valid.length !== 1)) {
      setError('รูปแบบอีเมลผู้ส่ง (Sender / Reply-To) ไม่ถูกต้อง (ระบุได้ 1 อีเมล)');
      return;
    }
    if (parsedRecipients.invalid.length > 0) {
      setError(`รูปแบบอีเมลผู้รับ (To) ไม่ถูกต้อง: ${parsedRecipients.invalid.join(', ')}`);
      return;
    }
    if (parsedCc.invalid.length > 0) {
      setError(`รูปแบบอีเมล CC ไม่ถูกต้อง: ${parsedCc.invalid.join(', ')}`);
      return;
    }
    if (parsedRecipients.valid.length === 0) {
      setError('กรุณาระบุอีเมลผู้รับอย่างน้อย 1 รายชื่อ (หรือใส่ชั่วคราวแล้วแก้ไขภายหลังได้ในหน้า Reports)');
      return;
    }
    if (approvedCardIds.length === 0) {
      setError(
        'ยังไม่มีบัตร SOC ที่ผ่านการอนุมัติ SSHE (06_approved / 07_report_approved) — สามารถกด "Print to PDF" เพื่อดูตัวอย่างได้ทันที หรืออนุมัติบัตรก่อนสร้างรายงาน'
      );
      return;
    }

    setBusy(true);
    try {
      const actorHeaders = getApiHeaders({
        id: activeUser.id,
        name: activeUser.name,
        role: activeUser.role,
        siteId: activeUser.siteId,
      });

      if (storageMode === 'postgres') {
        const createRes = await fetch(apiUrl('/api/reports'), {
          method: 'POST',
          headers: actorHeaders,
          body: JSON.stringify({
            cadence: 'Daily',
            period_label: trimmedPeriod,
            included_soc_ids: approvedCardIds,
            recipient_list: parsedRecipients.valid,
            summary_note: summaryNote.trim(),
            include_pdf_attachment: includePdfFlag,
          }),
        });
        const createJson = (await createRes.json().catch(() => ({}))) as {
          report?: { report_id: string; approval_hash?: string; status?: string };
          error?: string;
        };
        if (!createRes.ok || !createJson.report) {
          throw new Error(createJson.error || `บันทึกไม่สำเร็จ (${createRes.status})`);
        }

        const reportId = createJson.report.report_id;
        let finalHash = createJson.report.approval_hash;
        let providerStatus = 'draft';

        if (mode === 'print_and_email') {
          const approveRes = await fetch(
            apiUrl(`/api/reports/${encodeURIComponent(reportId)}/approve`),
            { method: 'POST', headers: actorHeaders }
          );
          const approveJson = (await approveRes.json().catch(() => ({}))) as {
            report?: { approval_hash?: string };
            error?: string;
          };
          if (!approveRes.ok) {
            throw new Error(approveJson.error || `อนุมัติล็อก SHA-256 ไม่สำเร็จ (${approveRes.status})`);
          }
          finalHash = approveJson.report?.approval_hash;

          const sendPayload: Record<string, unknown> = {};
          if (parsedReplyTo.valid[0]) sendPayload.reply_to = parsedReplyTo.valid[0];
          if (parsedCc.valid.length > 0) sendPayload.cc = parsedCc.valid;

          const sendRes = await fetch(
            apiUrl(`/api/reports/${encodeURIComponent(reportId)}/send`),
            {
              method: 'POST',
              headers: actorHeaders,
              body: JSON.stringify(sendPayload),
            }
          );
          const sendJson = (await sendRes.json().catch(() => ({}))) as {
            provider_status?: string;
            report?: { provider_status?: string };
            error?: string;
          };
          if (!sendRes.ok) {
            throw new Error(sendJson.error || `คำสั่งส่งอีเมลไม่สำเร็จ (${sendRes.status})`);
          }
          providerStatus = sendJson.provider_status || sendJson.report?.provider_status || 'staged_disabled';

          handleOpenPrintPreview(
            reportId,
            finalHash,
            providerStatus === 'accepted_by_provider'
              ? 'Approved & Sent (Resend)'
              : 'Approved & Staged (T06 Safe Guard)'
          );
        }

        await refreshFromServer();
        const message =
          mode === 'print_and_email'
            ? providerStatus === 'accepted_by_provider'
              ? `อนุมัติ (${reportId}), เปิดหน้าพิมพ์ PDF และส่งอีเมลผ่าน Resend แล้ว`
              : `บันทึกและอนุมัติ (${reportId}) + เปิดหน้าพิมพ์ PDF แล้ว — ระบบอยู่ในโหมด Safe (T06) จึงยังไม่ยิงอีเมลจริงออกภายนอก`
            : `บันทึกร่างรายงาน ${reportId} ลง PostgreSQL เรียบร้อยแล้ว (${approvedCardIds.length} บัตรที่อนุมัติแล้ว)`;

        setSuccessInfo({ reportId, hash: finalHash, providerStatus, message });
        onCompleted({ type: 'success', text: message });
      } else {
        // Demo Memory fallback
        const pkg = createReportDraft(
          'Daily',
          trimmedPeriod,
          approvedCardIds,
          summaryNote.trim(),
          parsedRecipients.valid
        );
        let finalHash = previewHash;
        if (mode === 'print_and_email') {
          const appRes = approveReport(pkg.report_id);
          if (!appRes.ok) throw new Error(appRes.error || 'อนุมัติไม่สำเร็จ');
          const sendRes = sendReport(pkg.report_id);
          if (!sendRes.ok) throw new Error(sendRes.error || 'ส่งรายงานไม่สำเร็จ');
          handleOpenPrintPreview(pkg.report_id, finalHash, 'Demo Mode (Approved & Staged)');
        }
        const message =
          mode === 'print_and_email'
            ? `สร้างรายงาน ${pkg.report_id} และเปิดหน้าพิมพ์ PDF แล้ว (โหมด Demo Memory — ไม่ส่งอีเมลจริง)`
            : `บันทึกร่างรายงาน ${pkg.report_id} แล้ว (โหมด Demo Memory)`;
        setSuccessInfo({ reportId: pkg.report_id, hash: finalHash, providerStatus: 'demo', message });
        onCompleted({ type: 'success', text: message });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการดำเนินการ');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="daily-report-modal-title"
        className="w-full max-w-xl bg-white dark:bg-[#0D1A2D] rounded-2xl border border-slate-200 dark:border-white/12 shadow-[0_24px_60px_-16px_rgba(11,21,38,0.28)] dark:shadow-[0_24px_64px_-16px_rgba(0,0,0,0.85)] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="p-2 rounded-xl bg-[#EDF5FC] dark:bg-sky-500/15 text-[#005CA9] dark:text-sky-400 shrink-0">
              <HeaderIcon className="w-4 h-4" />
            </span>
            <h3
              id="daily-report-modal-title"
              className="text-sm font-semibold text-[#0B1526] dark:text-white truncate"
            >
              {title}
            </h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {/* Active Snapshot Counts */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] px-3 py-2">
              <div className="text-[10px] text-slate-500 dark:text-slate-400">Approved SOC</div>
              <div className="text-base font-bold font-mono text-[#005CA9] dark:text-sky-400">
                {approvedCardIds.length}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] px-3 py-2">
              <div className="text-[10px] text-slate-500 dark:text-slate-400">PTW (Filtered)</div>
              <div className="text-base font-bold font-mono text-slate-900 dark:text-white">
                {ptwRows.length}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] px-3 py-2">
              <div className="text-[10px] text-slate-500 dark:text-slate-400">Pending SOC</div>
              <div className="text-base font-bold font-mono text-slate-900 dark:text-white">
                {socPendingRows.length}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] px-3 py-2">
              <div className="text-[10px] text-slate-500 dark:text-slate-400">Audit Rows</div>
              <div className="text-base font-bold font-mono text-slate-900 dark:text-white">
                {auditRows.length}
              </div>
            </div>
          </div>

          {usingFallbackCards && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-400/30 bg-amber-50 dark:bg-amber-500/15 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>
                ไม่พบบัตร SOC สถานะอนุมัติแล้วในช่วงวันที่ที่เลือก ระบบจึงดึงบัตรที่อนุมัติแล้วล่าสุดของแท่น {filters.site} ({approvedCardIds.length} ใบ) มาเตรียมไว้ให้ก่อน สามารถปรับแก้ภายหลังได้ที่หน้า Reports
              </span>
            </div>
          )}

          {/* Safety Guard Banner for Email mode */}
          {mode === 'print_and_email' && (
            <div
              className={`rounded-xl border px-3 py-2 text-[11px] flex items-start gap-2 ${
                isLiveEmail
                  ? 'border-emerald-200 dark:border-emerald-400/30 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-900 dark:text-emerald-200'
                  : 'border-sky-200 dark:border-sky-400/30 bg-sky-50 dark:bg-sky-500/12 text-sky-900 dark:text-sky-200'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {isLiveEmail
                  ? 'Email Live Mode พร้อมใช้งาน: กดยืนยันเพื่อล็อก SHA-256 Approval Hash, เปิดหน้าพิมพ์ PDF และส่งอีเมลผ่าน Resend'
                  : 'Safe Mode (T06 DR Guard): ระบบยังไม่ได้เปิด EMAIL_SENDING_ENABLED=true หรือตั้งค่า Resend — จะบันทึก + ล็อก SHA-256 + เปิดหน้าพิมพ์ PDF ให้โดยยังไม่ส่งอีเมลจริงออกภายนอก'}
              </span>
            </div>
          )}

          {successInfo ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-400/30 bg-emerald-50 dark:bg-emerald-500/15 px-3.5 py-3 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                <div className="space-y-1 min-w-0">
                  <div className="font-semibold">{successInfo.message}</div>
                  <div className="font-mono text-[10.5px] opacity-85 break-all">
                    ID: {successInfo.reportId}
                    {successInfo.hash ? ` · SHA-256: ${successInfo.hash}` : ''}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleOpenPrintPreview(successInfo.reportId, successInfo.hash, successInfo.providerStatus)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-slate-300 dark:border-white/15 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.06]"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print to PDF
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    setRoute('/admin/reports');
                  }}
                  className="medco-btn-primary px-4 py-2 rounded-full text-xs font-semibold"
                >
                  เปิดหน้า Reports & Sheets
                </button>
              </div>
            </div>
          ) : (
            <>
              <div>
                <label htmlFor="dr-period" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  รอบรายงาน (Period Label)
                </label>
                <input
                  id="dr-period"
                  type="text"
                  required
                  value={periodLabel}
                  onChange={(e) => setPeriodLabel(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#081221] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-[#005CA9] dark:focus:border-sky-400 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="dr-sender" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  อีเมลผู้ส่ง / ตอบกลับ (Sender / Reply-To)
                </label>
                <input
                  id="dr-sender"
                  type="email"
                  value={senderReplyTo}
                  onChange={(e) => setSenderReplyTo(e.target.value)}
                  placeholder="a_chanchai@hotmail.com"
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#081221] px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#005CA9] dark:focus:border-sky-400 focus:outline-none"
                />
                <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                  ส่งออกผ่าน Resend ด้วย <code className="font-mono">EMAIL_FROM</code> (SPF/DKIM) และตั้งค่า <code className="font-mono">reply_to</code> ไปยังอีเมลนี้
                </div>
              </div>

              <div>
                <label htmlFor="dr-recipients" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  อีเมลผู้รับหลัก (To — คั่นด้วย , หรือขึ้นบรรทัดใหม่)
                </label>
                <textarea
                  id="dr-recipients"
                  rows={2}
                  value={recipientInput}
                  onChange={(e) => setRecipientInput(e.target.value)}
                  placeholder="chanchaiaksorndet@gmail.com"
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#081221] px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#005CA9] dark:focus:border-sky-400 focus:outline-none"
                />
                {parsedRecipients.invalid.length > 0 && (
                  <div className="text-[10.5px] text-red-600 dark:text-red-300 mt-1">
                    อีเมลไม่ถูกต้อง: {parsedRecipients.invalid.join(', ')}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="dr-cc" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  อีเมลสำเนา (CC — คั่นด้วย , หรือขึ้นบรรทัดใหม่)
                </label>
                <input
                  id="dr-cc"
                  type="text"
                  value={ccInput}
                  onChange={(e) => setCcInput(e.target.value)}
                  placeholder="a_chanchai@hotmail.com"
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#081221] px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#005CA9] dark:focus:border-sky-400 focus:outline-none"
                />
                {parsedCc.invalid.length > 0 && (
                  <div className="text-[10.5px] text-red-600 dark:text-red-300 mt-1">
                    อีเมล CC ไม่ถูกต้อง: {parsedCc.invalid.join(', ')}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="dr-note" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  หมายเหตุสรุป (Summary Note — เพิ่มหรือแก้ไขภายหลังได้)
                </label>
                <textarea
                  id="dr-note"
                  rows={3}
                  value={summaryNote}
                  onChange={(e) => setSummaryNote(e.target.value)}
                  placeholder="สรุปประเด็นสำคัญหน้างาน การประสานงาน SIMOPS หรือข้อเสนอแนะกะถัดไป..."
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#081221] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#005CA9] dark:focus:border-sky-400 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includePdfFlag}
                    onChange={(e) => setIncludePdfFlag(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  แนบสถานะ PDF ในลายนิ้วมือ SHA-256 (T04)
                </label>
                <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  DB: {storageMode === 'postgres' ? 'PostgreSQL' : 'Demo Memory'}
                </span>
              </div>

              {previewHash && (
                <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] px-3 py-2 text-[10px] font-mono text-slate-600 dark:text-slate-300 break-all">
                  <strong>SHA-256 Preview:</strong> {previewHash}
                </div>
              )}

              {error && (
                <div className="rounded-xl border border-red-200 dark:border-red-400/30 bg-red-50 dark:bg-red-500/15 px-3 py-2 text-xs text-red-800 dark:text-red-200">
                  {error}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => handleOpenPrintPreview(undefined, previewHash || undefined, 'Preview')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full border border-slate-300 dark:border-white/15 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.06]"
                >
                  <Printer className="w-3.5 h-3.5" />
                  ดูตัวอย่าง PDF
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onClose}
                    className="px-3.5 py-2 rounded-full border border-slate-300 dark:border-white/15 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.06]"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="medco-btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold disabled:opacity-50"
                  >
                    {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {mode === 'print_and_email'
                      ? isLiveEmail
                        ? 'อนุมัติ พิมพ์ & ส่งอีเมล'
                        : 'อนุมัติ & พิมพ์ PDF (Safe T06)'
                      : mode === 'save'
                      ? 'บันทึกลงฐานข้อมูล'
                      : 'สร้างร่างรายงานประจำวัน'}
                  </button>
                </div>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
