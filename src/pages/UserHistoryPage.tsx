import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CopyCheck,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { useSocStore } from '../context/SocStore';
import { useUiLanguage } from '../lib/i18n';
import { STATUS_META } from '../types/soc';
import { formatThaiDateTime } from '../lib/cer';

export default function UserHistoryPage() {
  const { t } = useUiLanguage();
  const {
    cards,
    drafts,
    activeUser,
    isOfflineSimulated,
    canAccessCard,
    getLocationLabel,
    submitCard,
    deleteOfflineDraft,
    setSelectedCardId,
    setRoute,
    requestReopenCard,
    logRbacAttempt,
  } = useSocStore();

  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'info' | 'error' | 'success'; text: string } | null>(null);
  const [lookupSocId, setLookupSocId] = useState('SOC-2612-0031'); // Rig Bravo card for T04 IDOR test

  const visibleCards = useMemo(() => {
    return cards.filter((c) => {
      if (!canAccessCard(c).allowed) return false;
      if (activeUser.role === 'crew') return c.author_id === activeUser.id;
      return true;
    });
  }, [cards, activeUser]);

  const handleRetryDraft = async (clientId: string) => {
    const draft = drafts.find((d) => d.client_id === clientId);
    if (!draft) return;
    setRetryingId(clientId);
    setStatusMessage(null);
    const res = await submitCard({
      client_id: draft.client_id,
      location_id: draft.location_id,
      shift: draft.shift,
      language: draft.language,
      input_method: draft.input_method,
      observed_at: draft.observed_at,
      raw_text: draft.raw_text,
      immediate_action: draft.immediate_action,
      image_data_url: draft.image_data_url,
      file_count: draft.file_count,
      runAiOcr: draft.input_method !== 'smart_form' && Boolean(draft.image_data_url),
    });
    setRetryingId(null);

    if (res.ok && res.soc_id) {
      setStatusMessage({
        type: 'success',
        text: res.idempotent_hit
          ? `ตรวจสอบด้วยรหัสร่างเดิม (${clientId.slice(0, 8)}): พบว่าเซิร์ฟเวอร์รับไว้แล้ว คืนรหัส ${res.soc_id} และลบร่างซ้ำออกเรียบร้อย`
          : `ซิงก์ร่างออฟไลน์สำเร็จ! ได้รับรหัส ${res.soc_id}`,
      });
    } else {
      setStatusMessage({ type: 'error', text: res.error || 'ยังไม่สามารถส่งได้ (ตรวจสอบการเชื่อมต่อ)' });
    }
  };

  // T03: Test resending an already-submitted card's client_id
  const handleTestIdempotentResend = async (cardClientId: string, expectedSocId: string) => {
    const card = cards.find((c) => c.soc_id === expectedSocId);
    if (!card) return;
    const res = await submitCard({
      client_id: cardClientId,
      location_id: card.location_id,
      shift: card.shift,
      language: card.language,
      input_method: card.input_method,
      observed_at: card.observed_at,
      raw_text: card.raw_text,
      immediate_action: card.immediate_action,
      file_count: card.file_count,
      runAiOcr: false,
    });
    if (res.ok && res.idempotent_hit) {
      setStatusMessage({
        type: 'success',
        text: `ผ่านเกณฑ์ T03 (Idempotency): ส่งคำขอซ้ำด้วย client_id เดิม ระบบคืนรหัส ${res.soc_id} เดิมและไม่สร้างบัตรหรือแถวชีตซ้ำ`,
      });
    } else if (res.saved_offline) {
      setStatusMessage({
        type: 'info',
        text: 'ขณะนี้อยู่ในโหมดออฟไลน์ — ปิดโหมดออฟไลน์ก่อนเพื่อทดสอบ Idempotency กับเซิร์ฟเวอร์',
      });
    }
  };

  // T04: Direct URL / SOC ID lookup RBAC test
  const handleDirectIdLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const target = cards.find((c) => c.soc_id.toUpperCase() === lookupSocId.trim().toUpperCase());
    if (!target) {
      setStatusMessage({ type: 'error', text: `ไม่พบรหัสบัตร ${lookupSocId}` });
      return;
    }
    const access = canAccessCard(target);
    if (!access.allowed) {
      logRbacAttempt(target.soc_id);
      setStatusMessage({
        type: 'error',
        text: `${access.reason} (บันทึกเหตุการณ์ rbac_403 ลงประวัติระบบแล้ว)`,
      });
      return;
    }
    setStatusMessage({
      type: 'success',
      text: `อนุญาตเข้าถึง ${target.soc_id} (${target.site_id}) — ผ่านการตรวจสอบบทบาทและขอบเขตแท่น`,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{t.pages.userHistory.title}</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {activeUser.role === 'crew' ? t.pages.userHistory.subtitleOwn : `${t.pages.userHistory.subtitleSite} ${activeUser.siteLabel}`} · {t.pages.userHistory.subtitleSuffix}
          </p>
        </div>
      </div>

      {statusMessage && (
        <div
          className={`rounded-lg px-4 py-3 text-sm border ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : statusMessage.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-950'
              : 'bg-slate-50 border-slate-200 text-slate-800'
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      {/* Offline Draft Queue (Blueprint Page 6 & T03) */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <WifiOff className="w-4 h-4 text-amber-700" />
            <h3 className="text-sm font-semibold text-slate-900">
              {t.pages.userHistory.offlineQueueHeading} ({drafts.length})
            </h3>
          </div>
          <span className="text-xs text-slate-500">{t.pages.userHistory.offlineQueueNote}</span>
        </div>

        {drafts.length === 0 ? (
          <div className="px-5 py-6 text-xs text-slate-500">
            ไม่มีร่างค้างส่งในอุปกรณ์ (ทดลองเปิดสวิตช์ &ldquo;จำลองสัญญาณขาด&rdquo; ด้านบนแล้วสร้างบัตรเพื่อทดสอบ T03)
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {drafts.map((d) => (
              <div key={d.client_id} className="px-5 py-4 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-amber-800">ยังไม่ถึงระบบ</span>
                    <span className="text-slate-300">·</span>
                    <span className="font-mono text-slate-500">client_id: {d.client_id.slice(0, 8)}</span>
                    <span className="text-slate-300">·</span>
                    <span className="text-slate-600">{getLocationLabel(d.location_id)}</span>
                  </div>
                  <p className="text-sm text-slate-900 truncate max-w-2xl">
                    {d.raw_text || '(มีภาพแนบ/ลายมือ รออ่านเมื่อเชื่อมต่อ)'}
                  </p>
                  <div className="text-[11px] text-slate-500">
                    สร้างเมื่อ {formatThaiDateTime(d.created_at)} · กะ {d.shift} · ภาษา {d.language.toUpperCase()}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={retryingId === d.client_id || isOfflineSimulated}
                    onClick={() => handleRetryDraft(d.client_id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0F2942] text-white text-xs font-medium hover:bg-[#163858] disabled:opacity-40 whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {retryingId === d.client_id ? t.pages.userHistory.sending : t.pages.userHistory.sendToServer}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteOfflineDraft(d.client_id)}
                    className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:text-red-700 hover:bg-red-50"
                    aria-label="ลบร่าง"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* T04 Security / IDOR Verification Strip */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            <ShieldAlert className="w-4 h-4 text-[#0F2942]" />
            ทดสอบเงื่อนไขสิทธิ์หลังบ้าน (Blueprint หน้า 3 / T04)
          </div>
          <p className="text-xs text-slate-500">
            ลองระบุรหัสบัตรของผู้อื่นหรือแท่นอื่น (เช่น <span className="font-mono">SOC-2612-0031</span> ของ Rig Bravo หรือ <span className="font-mono">SOC-2612-0004</span> ของพนักงานอื่น) เพื่อตรวจสอบการปฏิเสธสิทธิ์ 403
          </p>
        </div>
        <form onSubmit={handleDirectIdLookup} className="flex items-center gap-2 shrink-0">
          <input
            type="text"
            value={lookupSocId}
            onChange={(e) => setLookupSocId(e.target.value)}
            className="w-40 rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-[#0F2942] focus:outline-none"
          />
          <button
            type="submit"
            className="px-3.5 py-1.5 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 whitespace-nowrap"
          >
            ทดสอบเปิดรหัสบัตร
          </button>
        </form>
      </section>

      {/* Submitted Cards Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">รายการบัตรที่เข้าระบบแล้ว ({visibleCards.length} ใบ)</h3>
        </div>

        {visibleCards.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-500">
            ไม่พบบัตรภายใต้สิทธิ์ของบัญชีปัจจุบัน
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4">SOC ID / รุ่น</th>
                  <th className="py-2.5 px-4">พื้นที่ / กะ</th>
                  <th className="py-2.5 px-4">ข้อความและเหตุผลส่งกลับ</th>
                  <th className="py-2.5 px-4">สถานะ</th>
                  <th className="py-2.5 px-4 text-right">การดำเนินการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {visibleCards.map((card) => {
                  const st = STATUS_META[card.status];
                  const isApproved = card.status === '06_approved' || card.status === '07_report_approved';
                  return (
                    <tr key={card.soc_id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900">{card.soc_id}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          r{card.revision} · {card.language.toUpperCase()}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top">
                        <div className="text-slate-800">{getLocationLabel(card.location_id)}</div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {card.report_date} · {card.shift}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top max-w-md">
                        <p className="text-slate-800 line-clamp-2">{card.confirmed_text || card.raw_text}</p>
                        {card.status === '05_returned' && card.return_reason && (
                          <div className="mt-1 flex items-start gap-1 text-[11px] text-red-700">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>เหตุผลส่งกลับ: {card.return_reason}</span>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            st.tone === 'green'
                              ? 'text-emerald-700'
                              : st.tone === 'red'
                              ? 'text-red-700'
                              : st.tone === 'amber'
                              ? 'text-amber-700'
                              : 'text-slate-700'
                          }`}
                        >
                          {st.code} · {st.labelTh}
                        </span>
                      </td>
                      <td className="py-3 px-4 align-top text-right whitespace-nowrap space-x-2">
                        {(card.status === '03_pending_confirm' || card.status === '05_returned') && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCardId(card.soc_id);
                              setRoute('/user/review');
                            }}
                            className="text-[#D95D18] font-semibold hover:underline"
                          >
                            แก้ไข/ยืนยัน
                          </button>
                        )}
                        {isApproved && (
                          <button
                            type="button"
                            onClick={() => {
                              requestReopenCard(card.soc_id, 'ผู้เขียนขอเปิดรุ่นใหม่เพื่อเพิ่มเติมข้อมูลหน้างาน');
                              setStatusMessage({
                                type: 'info',
                                text: `ส่งคำขอเปิดรุ่นใหม่สำหรับ ${card.soc_id} เข้าคิว SSHE เรียบร้อย`,
                              });
                            }}
                            className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 hover:underline"
                          >
                            <RefreshCw className="w-3 h-3" />
                            ขอเปิดรุ่นใหม่
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleTestIdempotentResend(card.client_id, card.soc_id)}
                          title="ทดสอบ T03: ส่งซ้ำด้วย client_id เดิม"
                          className="inline-flex items-center gap-1 text-slate-500 hover:text-[#0F2942] hover:underline"
                        >
                          <CopyCheck className="w-3 h-3" />
                          ทดสอบ T03
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
