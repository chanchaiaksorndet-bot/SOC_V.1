import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  HelpCircle,
  RefreshCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useSocStore } from '../context/SocStore';
import { STATUS_META } from '../types/soc';
import { computeCER, detectNegationTerms, formatThaiDateTime } from '../lib/cer';

export default function UserReviewPage() {
  const {
    cards,
    activeUser,
    selectedCardId,
    setSelectedCardId,
    canAccessCard,
    getLocationLabel,
    confirmCard,
    runOcrForCard,
    setRoute,
  } = useSocStore();

  const actionableCards = useMemo(() => {
    return cards.filter((c) => {
      if (c.status !== '03_pending_confirm' && c.status !== '05_returned') return false;
      return canAccessCard(c).allowed;
    });
  }, [cards, activeUser]);

  const currentCard = useMemo(() => {
    if (selectedCardId) {
      const match = actionableCards.find((c) => c.soc_id === selectedCardId);
      if (match) return match;
    }
    return actionableCards[0] || null;
  }, [actionableCards, selectedCardId]);

  const [confirmedText, setConfirmedText] = useState('');
  const [immediateAction, setImmediateAction] = useState('');
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (currentCard) {
      setConfirmedText(currentCard.confirmed_text || currentCard.raw_text || '');
      setImmediateAction(currentCard.immediate_action || '');
      setZoom(1);
      setNotice(null);
    }
  }, [currentCard?.soc_id, currentCard?.raw_text]);

  const liveCer = useMemo(() => {
    if (!currentCard || !currentCard.raw_text) return null;
    return computeCER(confirmedText || currentCard.raw_text, currentCard.raw_text);
  }, [currentCard, confirmedText]);

  const negations = useMemo(() => detectNegationTerms(confirmedText), [confirmedText]);

  const handleConfirm = async (requestHumanHelp = false) => {
    if (!currentCard) return;
    if (!requestHumanHelp && !confirmedText.trim()) {
      setNotice({ type: 'error', text: 'กรุณากรอกหรือยืนยันข้อความต้นฉบับก่อนส่งต่อ' });
      return;
    }
    setBusy(true);
    setNotice(null);
    const res = await confirmCard({
      soc_id: currentCard.soc_id,
      confirmed_text: confirmedText.trim(),
      immediate_action: immediateAction.trim(),
      requestHumanHelp,
    });
    setBusy(false);

    if (res.ok) {
      setNotice({
        type: res.aiError ? 'warning' : 'success',
        text: requestHumanHelp
          ? `ส่งบัตร ${currentCard.soc_id} เข้าคิวคนช่วยอ่านเรียบร้อย (ไม่เดาคำที่อ่านไม่ออก)`
          : res.aiError
          ? `ยืนยันต้นฉบับ ${currentCard.soc_id} แล้ว และส่งเข้าคิว SSHE (${res.aiError})`
          : `ยืนยันต้นฉบับ ${currentCard.soc_id} และแปลภาษาด้วย Gemini AI สำเร็จ! ส่งต่อไปยังคิวตรวจ SSHE แล้ว`,
      });
    }
  };

  const handleRerunOcr = async () => {
    if (!currentCard) return;
    setOcrBusy(true);
    setNotice(null);
    const res = await runOcrForCard(currentCard.soc_id);
    setOcrBusy(false);
    if (!res.ok) {
      setNotice({ type: 'error', text: res.error || 'ไม่สามารถรัน AI OCR ซ้ำได้' });
    } else {
      setNotice({ type: 'success', text: 'อ่านข้อความจากภาพด้วย Gemini Vision OCR ใหม่เรียบร้อย' });
    }
  };

  if (activeUser.role === 'it_settings') {
    return (
      <div className="max-w-3xl bg-white border border-slate-200 rounded-lg p-6">
        <h2 className="text-base font-semibold text-slate-900">สิทธิ์ถูกจำกัด (403 Scope Guard)</h2>
        <p className="mt-1.5 text-sm text-slate-600">
          บัญชีผู้ดูแลการตั้งค่า (IT Access Admin) ไม่ได้รับสิทธิ์ในการอ่านเนื้อหาบัตร SOC ตามข้อกำหนดพิมพ์เขียวหน้า 3
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">03. ตรวจสอบและยืนยันต้นฉบับโดยผู้เขียน</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            ขยายภาพต้นฉบับเทียบกับผลอ่านครั้งแรกจาก AI · ห้ามตีความช่องที่อ่านไม่ได้เป็น &ldquo;ไม่มีอันตราย&rdquo;
          </p>
        </div>
        <button
          type="button"
          onClick={() => setRoute('/user/create')}
          className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
        >
          สร้างบัตรใหม่
        </button>
      </div>

      {notice && (
        <div
          className={`rounded-lg px-4 py-3 text-sm border flex items-center justify-between gap-3 ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : notice.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-950'
              : 'bg-red-50 border-red-200 text-red-950'
          }`}
        >
          <span>{notice.text}</span>
          {notice.type !== 'error' && (
            <button
              type="button"
              onClick={() => setRoute('/admin/review')}
              className="text-xs font-semibold underline whitespace-nowrap"
            >
              ดูในคิว SSHE Review
            </button>
          )}
        </div>
      )}

      {actionableCards.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-3">
          <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
          <p className="text-sm font-semibold text-slate-900">ไม่มีบัตรที่รอยืนยันต้นฉบับหรือถูกส่งกลับในขณะนี้</p>
          <p className="text-xs text-slate-500">
            คุณสามารถสร้างบัตรใหม่พร้อมทดสอบอ่านข้อความจากภาพถ่าย/ลายมือด้วย Gemini OCR ได้ทันที
          </p>
          <button
            type="button"
            onClick={() => setRoute('/user/create')}
            className="mt-2 px-4 py-2 rounded-lg bg-[#D95D18] text-white text-xs font-semibold hover:bg-[#BF4E10]"
          >
            สร้างบัตร SOC ใหม่
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Queue */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900">คิวรอยืนยัน / ส่งกลับ ({actionableCards.length})</span>
            </div>
            <div className="divide-y divide-slate-100">
              {actionableCards.map((card) => {
                const active = currentCard?.soc_id === card.soc_id;
                const st = STATUS_META[card.status];
                return (
                  <button
                    key={card.soc_id}
                    type="button"
                    onClick={() => setSelectedCardId(card.soc_id)}
                    className={`w-full text-left px-4 py-3.5 transition-colors ${
                      active ? 'bg-slate-100/90' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900">{card.soc_id}</span>
                      <span
                        className={`text-[11px] font-medium ${
                          st.tone === 'red' ? 'text-red-700' : 'text-amber-700'
                        }`}
                      >
                        {st.code} · {st.labelTh}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-700 line-clamp-2">{card.confirmed_text || card.raw_text || '(รอถอดความ)'}</p>
                    <div className="mt-1.5 text-[11px] text-slate-500">
                      {card.language.toUpperCase()} · {card.shift} · {formatThaiDateTime(card.observed_at)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Side-by-Side Workbench */}
          {currentCard && (
            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-[#0F2942]">{currentCard.soc_id}</span>
                    <span className="text-xs text-slate-400">·</span>
                    <span className="text-xs text-slate-600">{getLocationLabel(currentCard.location_id)}</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    ภาษา: {currentCard.language.toUpperCase()} · วิธีนำเข้า: {currentCard.input_method} · รุ่นข้อมูล r{currentCard.revision}
                  </p>
                </div>

                {liveCer && (
                  <div className="text-right">
                    <div className="text-[11px] text-slate-500">CER ก่อนคนแก้ (Live)</div>
                    <div className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                      {liveCer.cerPercent}% ({liveCer.edits}/{liveCer.refLength})
                    </div>
                  </div>
                )}
              </div>

              {/* Returned reason banner */}
              {currentCard.status === '05_returned' && currentCard.return_reason && (
                <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-xs text-red-900 space-y-1">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 text-red-700" />
                    เหตุผลที่ SSHE ส่งกลับแก้ไข ({currentCard.return_field || 'ข้อมูลทั่วไป'})
                  </div>
                  <p>{currentCard.return_reason}</p>
                </div>
              )}

              {/* Original image viewer with zoom */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">ต้นฉบับ (ภาพ / ไฟล์แนบ)</span>
                  <div className="flex items-center gap-2">
                    {currentCard.image_data_url && (
                      <>
                        <button
                          type="button"
                          onClick={handleRerunOcr}
                          disabled={ocrBusy}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${ocrBusy ? 'animate-spin' : ''}`} />
                          {ocrBusy ? 'กำลังอ่าน...' : 'อ่านภาพใหม่ด้วย AI'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
                          className="p-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
                          aria-label="ย่อภาพ"
                        >
                          <ZoomOut className="w-3.5 h-3.5" />
                        </button>
                        <span className="font-mono text-xs tabular-nums text-slate-600 w-11 text-center">
                          {Math.round(zoom * 100)}%
                        </span>
                        <button
                          type="button"
                          onClick={() => setZoom((z) => Math.min(2.25, Number((z + 0.25).toFixed(2))))}
                          className="p-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
                          aria-label="ขยายภาพ"
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {currentCard.image_data_url ? (
                  <div className="border border-slate-200 rounded-lg bg-slate-50 overflow-auto max-h-[290px] p-2">
                    <img
                      src={currentCard.image_data_url}
                      alt={`ภาพต้นฉบับ ${currentCard.soc_id}`}
                      referrerPolicy="no-referrer"
                      style={{ transform: `scale(${zoom})`, transformOrigin: 'top left' }}
                      className="max-w-full rounded transition-transform"
                    />
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-lg bg-slate-50 px-4 py-3 text-xs text-slate-600">
                    <div className="font-medium text-slate-800 mb-1">ผลอ่านครั้งแรกจากระบบ ({currentCard.model_version || 'OCR'})</div>
                    <p className="font-mono text-slate-700 leading-relaxed">{currentCard.raw_text || '(ไม่มีภาพแนบ — กรอกผ่านฟอร์ม)'}</p>
                  </div>
                )}
              </div>

              {/* Editable Confirmed Text */}
              <div className="space-y-3">
                <div>
                  <label htmlFor="confirm-text" className="block text-xs font-semibold text-slate-700 mb-1">
                    ข้อความที่ผู้เขียนยืนยันความหมาย (แก้ไขคำที่ AI อ่านคลาดเคลื่อนได้ที่นี่)
                  </label>
                  <textarea
                    id="confirm-text"
                    rows={3}
                    value={confirmedText}
                    onChange={(e) => setConfirmedText(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F2942] focus:outline-none"
                  />
                  {negations.length > 0 && (
                    <p className="mt-1.5 text-xs text-amber-800">
                      ตรวจพบคำปฏิเสธสำคัญ: <span className="font-semibold">{negations.join(', ')}</span> — ระบบจะเน้นให้ผู้ตรวจ SSHE ตรวจสอบความหมายภาษาอังกฤษไม่ให้ตกหล่น
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="confirm-imm" className="block text-xs font-semibold text-slate-700 mb-1">
                    การจัดการทันทีหน้างาน (Immediate Action)
                  </label>
                  <input
                    id="confirm-imm"
                    type="text"
                    value={immediateAction}
                    onChange={(e) => setImmediateAction(e.target.value)}
                    placeholder="หากไม่มีข้อมูล ระบบจะแสดงว่า 'รอชี้แจง'"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F2942] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleConfirm(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  อ่านไม่ออก — ขอคนช่วยอ่าน
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleConfirm(false)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0F2942] text-white text-xs font-semibold hover:bg-[#163858] disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {busy ? 'กำลังส่งแปลด้วย Gemini AI...' : 'ยืนยันต้นฉบับและส่งแปลภาษา (AI Translate)'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
