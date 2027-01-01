import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  GitBranch,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
  ZoomIn,
} from 'lucide-react';
import { useSocStore } from '../context/SocStore';
import { useUiLanguage } from '../lib/i18n';
import {
  SEVERITY_LEVELS,
  SSHE_CATEGORIES,
  STATUS_META,
  type ActionStatus,
  type SSHECategory,
  type SeverityLevel,
} from '../types/soc';
import { apiUrl, getApiHeaders } from '../lib/api';
import { formatThaiDateTime, hasNegationMismatch } from '../lib/cer';

type QueueFilter = 'pending' | 'approved' | 'returned' | 'all';

export default function AdminReviewPage() {
  const { t } = useUiLanguage();
  const {
    cards,
    actions,
    glossary,
    activeUser,
    storageMode,
    selectedCardId,
    setSelectedCardId,
    canAccessCard,
    getLocationLabel,
    reviewCard,
    simulateConcurrentRevisionBump,
    addActionItem,
    updateActionStatus,
  } = useSocStore();

  const [filter, setFilter] = useState<QueueFilter>('pending');
  const [search, setSearch] = useState('');

  const scopedCards = useMemo(() => {
    return cards.filter((c) => {
      if (!canAccessCard(c).allowed) return false;
      if (filter === 'pending' && c.status !== '04_pending_review') return false;
      if (filter === 'approved' && c.status !== '06_approved' && c.status !== '07_report_approved') return false;
      if (filter === 'returned' && c.status !== '05_returned') return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          c.soc_id.toLowerCase().includes(q) ||
          c.confirmed_text.toLowerCase().includes(q) ||
          c.approved_en.toLowerCase().includes(q) ||
          c.translation_draft.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [cards, activeUser, filter, search]);

  const currentCard = useMemo(() => {
    if (selectedCardId) {
      const m = scopedCards.find((c) => c.soc_id === selectedCardId);
      if (m) return m;
    }
    return scopedCards[0] || null;
  }, [scopedCards, selectedCardId]);

  // Workbench editor state (captures loadedRevision for Optimistic Lock check!)
  const [loadedRevision, setLoadedRevision] = useState<number>(1);
  const [approvedEn, setApprovedEn] = useState('');
  const [category, setCategory] = useState<SSHECategory>('Lifting & Rigging');
  const [severity, setSeverity] = useState<SeverityLevel>('Medium');
  const [aiTransOk, setAiTransOk] = useState(true);
  const [aiCatOk, setAiCatOk] = useState(true);
  const [criticalCaught, setCriticalCaught] = useState(false);

  const [showReturnBox, setShowReturnBox] = useState(false);
  const [returnField, setReturnField] = useState('ข้อความต้นฉบับ / ความหมายไม่ชัดเจน');
  const [returnReason, setReturnReason] = useState('');

  // Follow-up Action form
  const [actionDesc, setActionDesc] = useState('');
  const [actionOwner, setActionOwner] = useState('Deck Foreman (MM-434)');
  const [actionDue, setActionDue] = useState(() =>
    new Date(Date.now() + (7 * 60 + 3 * 24 * 60) * 60 * 1000).toISOString().slice(0, 10)
  );

  const [retranslating, setRetranslating] = useState(false);
  const [signedImageUrl, setSignedImageUrl] = useState<string>('');
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [banner, setBanner] = useState<{
    type: 'success' | 'error' | 'conflict';
    message: string;
  } | null>(null);

  const syncEditorFromCard = (card: typeof currentCard) => {
    if (!card) return;
    setLoadedRevision(card.revision);
    setApprovedEn(card.approved_en || card.translation_draft || '');
    setCategory(card.category || card.suggested_category || 'Equipment Integrity');
    setSeverity(card.severity || card.suggested_severity || 'Medium');
    setAiTransOk(card.ai_translation_accurate ?? true);
    setAiCatOk(card.ai_category_accurate ?? true);
    setCriticalCaught(card.critical_error_caught ?? false);
    setShowReturnBox(false);
    setReturnReason('');
    setBanner(null);
  };

  useEffect(() => {
    syncEditorFromCard(currentCard);
    setSignedImageUrl('');
    setLightboxOpen(false);
  }, [currentCard?.soc_id]);

  // Fetch short-lived private signed URL for original SOC card photos when loaded from PostgreSQL
  useEffect(() => {
    if (
      !currentCard ||
      currentCard.image_data_url ||
      !currentCard.file_id ||
      storageMode !== 'postgres' ||
      activeUser.role === 'executive'
    ) {
      return;
    }
    if (!/^FILE-\d{4}-[0-9A-F]{8}$/.test(currentCard.file_id)) return;
    let cancelled = false;
    const headers = getApiHeaders({
      id: activeUser.id,
      name: activeUser.name,
      role: activeUser.role,
      siteId: activeUser.siteId,
    });
    fetch(apiUrl(`/api/files/${encodeURIComponent(currentCard.file_id)}/signed-url`), {
      headers,
      credentials: 'include',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.signed_url) {
          const resolved = data.signed_url.startsWith('http')
            ? data.signed_url
            : apiUrl(data.signed_url);
          setSignedImageUrl(resolved);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [
    currentCard?.soc_id,
    currentCard?.file_id,
    currentCard?.image_data_url,
    storageMode,
    activeUser.id,
    activeUser.name,
    activeUser.role,
    activeUser.siteId,
  ]);

  const effectiveImageUrl = currentCard?.image_data_url || signedImageUrl;

  const cardActions = useMemo(
    () => (currentCard ? actions.filter((a) => a.soc_id === currentCard.soc_id) : []),
    [actions, currentCard?.soc_id]
  );

  const negationDropDetected = useMemo(() => {
    if (!currentCard) return false;
    return hasNegationMismatch(currentCard.confirmed_text || currentCard.raw_text, approvedEn);
  }, [currentCard, approvedEn]);

  const canModify = activeUser.role === 'sshe_reviewer' || activeUser.role === 'sshe_admin';

  if (activeUser.role === 'it_settings' || activeUser.role === 'crew') {
    return (
      <div className="max-w-3xl bg-white border border-slate-200 rounded-lg p-6">
        <h2 className="text-base font-semibold text-slate-900">หน้านี้สงวนสิทธิ์เฉพาะทีม SSHE และผู้บริหาร</h2>
        <p className="mt-1.5 text-sm text-slate-600">
          {activeUser.role === 'it_settings'
            ? 'ผู้ดูแลบัญชี (IT Settings) ไม่ได้รับสิทธิ์อ่านหรือรับรองข้อความบัตร SOC โดยอัตโนมัติ (Blueprint หน้า 3)'
            : 'พนักงานหน้างานสามารถดูเฉพาะบัตรของตนเองในหน้า "ประวัติและร่างรอส่ง" — สลับบทบาทเป็น "ผู้ตรวจ SSHE" เพื่อทดลองหน้าตรวจรับรอง'}
        </p>
      </div>
    );
  }

  const handleRetranslateWithAi = async () => {
    if (!currentCard) return;
    setRetranslating(true);
    setBanner(null);
    try {
      const res = await fetch(apiUrl('/api/ai/translate'), {
        method: 'POST',
        headers: getApiHeaders({
          id: activeUser.id,
          name: activeUser.name,
          role: activeUser.role,
          siteId: activeUser.siteId,
        }),
        credentials: 'include',
        body: JSON.stringify({
          confirmed_text: currentCard.confirmed_text || currentCard.raw_text,
          immediate_action: currentCard.immediate_action,
          language: currentCard.language,
          glossary,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const baseError = data.error || 'เรียก AI แปลภาษาไม่สำเร็จ';
        const needsPasscodeHint =
          res.status === 401 ||
          res.status === 403 ||
          /passcode|รหัสผ่าน|unauthorized/i.test(String(baseError));
        setBanner({
          type: 'error',
          message: needsPasscodeHint
            ? `${baseError} — กรุณากรอกรหัสผ่านสิทธิ์ AI (PASSCODE) ที่มุมล่างซ้ายของ Sidebar หรือพิมพ์คำแปลภาษาอังกฤษเองในช่องด้านขวา`
            : baseError,
        });
      } else {
        setApprovedEn(data.translation_draft || approvedEn);
        if (data.suggested_category) setCategory(data.suggested_category as SSHECategory);
        if (data.suggested_severity) setSeverity(data.suggested_severity as SeverityLevel);
        setBanner({
          type: 'success',
          message: `สร้างฉบับแปลใหม่ด้วย Gemini AI (${data.duration_ms} ms) — กรุณาตรวจคำปฏิเสธและศัพท์เทคนิคก่อนรับรอง`,
        });
      }
    } catch (err) {
      setBanner({ type: 'error', message: err instanceof Error ? err.message : 'เชื่อมต่อ AI ไม่สำเร็จ' });
    } finally {
      setRetranslating(false);
    }
  };

  const handleApprove = () => {
    if (!currentCard) return;
    if (!approvedEn.trim()) {
      setBanner({
        type: 'error',
        message:
          'กรุณากรอกหรือตรวจรับรองข้อความรายงานภาษาอังกฤษก่อนอนุมัติ — กด "แปลใหม่ด้วย Gemini AI" (ใส่ PASSCODE ที่มุมล่างซ้ายก่อน) หรือพิมพ์ข้อความภาษาอังกฤษเองในช่องด้านขวา',
      });
      return;
    }
    if (negationDropDetected) {
      setBanner({
        type: 'error',
        message: 'ตรวจพบการละคำปฏิเสธในฉบับแปลภาษาอังกฤษ (เช่น ขาด "not yet" / "not") กรุณาแก้ไขก่อนรับรองเพื่อป้องกันข้อผิดพลาดสำคัญ (T02)',
      });
      setCriticalCaught(true);
      setAiTransOk(false);
      return;
    }

    const res = reviewCard({
      soc_id: currentCard.soc_id,
      expected_revision: loadedRevision,
      decision: 'approve',
      approved_en: approvedEn,
      category,
      severity,
      ai_translation_accurate: aiTransOk,
      ai_category_accurate: aiCatOk,
      critical_error_caught: criticalCaught,
    });

    if (res.conflict) {
      setBanner({ type: 'conflict', message: res.error || '409 Conflict' });
      return;
    }
    if (!res.ok) {
      setBanner({ type: 'error', message: res.error || 'ไม่สามารถอนุมัติบัตรได้' });
      return;
    }
    setBanner({
      type: 'success',
      message: `รับรองบัตร ${currentCard.soc_id} เรียบร้อย (สถานะ 06 อนุมัติบัตรแล้ว) ปรับยอด Dashboard และส่งเข้าคิวซิงก์ Google Sheets แล้ว`,
    });
  };

  const handleReturn = () => {
    if (!currentCard) return;
    const res = reviewCard({
      soc_id: currentCard.soc_id,
      expected_revision: loadedRevision,
      decision: 'return',
      return_field: returnField,
      return_reason: returnReason,
      ai_translation_accurate: aiTransOk,
      critical_error_caught: criticalCaught,
    });
    if (res.conflict) {
      setBanner({ type: 'conflict', message: res.error || '409 Conflict' });
      return;
    }
    if (!res.ok) {
      setBanner({ type: 'error', message: res.error || 'ไม่สามารถส่งกลับบัตรได้' });
      return;
    }
    setBanner({
      type: 'success',
      message: `ส่งกลับบัตร ${currentCard.soc_id} ให้ผู้เขียนแก้ไขแล้ว พร้อมบันทึกเหตุผลและประวัติรุ่น`,
    });
  };

  const handleAddAction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentCard || !actionDesc.trim()) return;
    addActionItem({
      soc_id: currentCard.soc_id,
      description: actionDesc,
      owner: actionOwner,
      due_date: actionDue,
    });
    setActionDesc('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{t.pages.adminReview.title}</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {activeUser.siteLabel} · {t.pages.adminReview.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.pages.adminReview.searchPlaceholder}
            className="w-52 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-[#005CA9] focus:outline-none"
          />
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'pending', label: t.pages.adminReview.tabPending },
                { id: 'approved', label: t.pages.adminReview.tabApproved },
                { id: 'returned', label: t.pages.adminReview.tabReturned },
                { id: 'all', label: t.pages.adminReview.tabAll },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filter === tab.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Card List */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-900">รายการบัตร ({scopedCards.length})</span>
            <span className="text-slate-500 font-mono">{activeUser.siteId}</span>
          </div>
          {scopedCards.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">ไม่มีรายการในตัวกรองนี้</div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
              {scopedCards.map((card) => {
                const active = currentCard?.soc_id === card.soc_id;
                const st = STATUS_META[card.status];
                const englishDraft = (card.approved_en || card.translation_draft || '').trim();
                const needsTranslation = card.status === '04_pending_review' && !englishDraft;
                const hasDrop =
                  card.status === '04_pending_review' &&
                  Boolean(englishDraft) &&
                  hasNegationMismatch(card.confirmed_text || card.raw_text, englishDraft);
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
                        className={`text-[11px] font-medium whitespace-nowrap ${
                          hasDrop
                            ? 'text-red-700 font-semibold'
                            : needsTranslation
                            ? 'text-sky-700 dark:text-sky-300 font-semibold'
                            : st.tone === 'green'
                            ? 'text-emerald-700'
                            : st.tone === 'red'
                            ? 'text-red-700'
                            : 'text-slate-600'
                        }`}
                      >
                        {hasDrop
                          ? 'พบคำปฏิเสธหาย (T02)'
                          : needsTranslation
                          ? 'รอคำแปลภาษาอังกฤษ'
                          : `${st.code} · ${st.labelTh}`}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-700 line-clamp-2">{card.confirmed_text || card.raw_text}</p>
                    <div className="mt-1.5 text-[11px] text-slate-500">
                      {card.language.toUpperCase()} · {card.shift} · r{card.revision} · {card.suggested_category || 'รอจัดหมวด'}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Side-by-Side Review Panel */}
        {currentCard ? (
          <div className="lg:col-span-8 space-y-5">
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
              {/* Header & Optimistic Lock Status */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-base font-bold text-[#005CA9]">{currentCard.soc_id}</span>
                    <span className="text-slate-300">·</span>
                    <span className="text-xs font-medium text-slate-700">{getLocationLabel(currentCard.location_id)}</span>
                    <span className="text-slate-300">·</span>
                    <span className="text-xs text-slate-500 font-mono">
                      {currentCard.report_date} ({currentCard.shift})
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    ผู้เขียน: {currentCard.author_name} · ภาษา: {currentCard.language.toUpperCase()} · รุ่นที่เปิดตรวจ:{' '}
                    <span className="font-mono font-semibold text-slate-800">r{loadedRevision}</span>
                    {currentCard.revision !== loadedRevision && (
                      <span className="text-red-700 font-semibold ml-1">
                        (เซิร์ฟเวอร์อัปเดตเป็น r{currentCard.revision} แล้ว!)
                      </span>
                    )}
                  </p>
                </div>

                {canModify && (
                  <button
                    type="button"
                    onClick={() => simulateConcurrentRevisionBump(currentCard.soc_id)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-200 text-[11px] font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                    title="จำลองผู้ตรวจคนที่สองแก้บัตรนี้พร้อมกันเพื่อทดสอบ Optimistic Locking (409 Conflict)"
                  >
                    <GitBranch className="w-3.5 h-3.5" />
                    จำลองแก้ชนกัน (Test 409)
                  </button>
                )}
              </div>

              {/* Status / Conflict Banner */}
              {banner && (
                <div
                  className={`rounded-lg px-4 py-3 text-xs border flex flex-wrap items-center justify-between gap-3 ${
                    banner.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : 'bg-red-50 border-red-200 text-red-950'
                  }`}
                >
                  <span>{banner.message}</span>
                  {banner.type === 'conflict' && (
                    <button
                      type="button"
                      onClick={() => syncEditorFromCard(currentCard)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-red-700 text-white font-semibold hover:bg-red-800 whitespace-nowrap"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      โหลดรุ่นล่าสุด (r{currentCard.revision})
                    </button>
                  )}
                </div>
              )}

              {/* Pending Translation calm notice (prevents false-positive T02 alarm on blank box) */}
              {canModify && currentCard.status === '04_pending_review' && !approvedEn.trim() && (
                <div className="rounded-lg bg-sky-100 border border-sky-200 px-4 py-2.5 flex items-start gap-2.5 text-xs text-sky-900">
                  <Sparkles className="w-4 h-4 text-[#005CA9] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">รอคำแปลภาษาอังกฤษ:</span>{' '}
                    กดปุ่ม <span className="font-semibold">&ldquo;แปลใหม่ด้วย Gemini AI&rdquo;</span> ด้านขวา (กรอก PASSCODE ที่มุมล่างซ้ายก่อน) หรือพิมพ์คำแปลภาษาอังกฤษเองก่อนกดอนุมัติ
                  </div>
                </div>
              )}

              {/* Negation Drop Alert (Blueprint Page 2 & T02) */}
              {negationDropDetected && (
                <div className="rounded-lg bg-red-50 border border-red-300 px-4 py-3 flex items-start gap-3">
                  <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                  <div className="text-xs text-red-950 space-y-1">
                    <div className="font-semibold">
                      คำเตือนความหมายสำคัญ (T02 Negation Guard): ฉบับแปลภาษาอังกฤษละคำปฏิเสธจากต้นฉบับ!
                    </div>
                    <p>
                      ต้นฉบับมีคำปฏิเสธ ({currentCard.negation_alert?.join(', ')}) แต่ไม่พบคำปฏิเสธในฉบับแปลภาษาอังกฤษ ระบบบล็อกการอนุมัติจนกว่าจะแก้ไขคำแปลให้ถูกต้อง (เช่น เติม <span className="font-mono font-semibold">&ldquo;has not yet been&rdquo;</span>) หรือส่งกลับ
                    </p>
                  </div>
                </div>
              )}

              {/* Side-by-Side Source vs English Translation */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-3 border border-slate-200 rounded-lg p-4 bg-slate-50/70">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-800">
                      ต้นฉบับที่ผู้เขียนยืนยัน ({currentCard.language.toUpperCase()})
                    </span>
                    {currentCard.needs_human_transcribe && (
                      <span className="text-[11px] font-semibold text-amber-800">ขอคนช่วยอ่าน</span>
                    )}
                  </div>
                  <p className="text-sm text-slate-900 leading-relaxed whitespace-pre-wrap">
                    {currentCard.confirmed_text || currentCard.raw_text}
                  </p>
                  <div className="pt-2 border-t border-slate-200/80 text-xs text-slate-600">
                    <span className="font-semibold text-slate-700">การจัดการทันที: </span>
                    {currentCard.immediate_action || 'รอชี้แจง'}
                  </div>
                  {effectiveImageUrl && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>ภาพต้นฉบับ (Private Storage)</span>
                        <button
                          type="button"
                          onClick={() => setLightboxOpen(true)}
                          className="inline-flex items-center gap-1 text-[#005CA9] font-medium hover:underline"
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                          ขยายดูภาพเต็ม
                        </button>
                      </div>
                      <img
                        src={effectiveImageUrl}
                        alt={`ภาพต้นฉบับ ${currentCard.soc_id}`}
                        referrerPolicy="no-referrer"
                        onClick={() => setLightboxOpen(true)}
                        className="w-full max-h-44 object-contain rounded border border-slate-200 bg-white cursor-zoom-in"
                      />
                    </div>
                  )}
                </div>

                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="approved-en" className="text-xs font-semibold text-slate-800 whitespace-nowrap">
                      รายงานภาษาอังกฤษสำหรับ SSHE รับรอง
                    </label>
                    {canModify && (
                      <button
                        type="button"
                        disabled={retranslating}
                        onClick={handleRetranslateWithAi}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#005CA9] hover:underline disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[#D95D18] shrink-0" />
                        <span>{retranslating ? 'กำลังแปล...' : 'แปลใหม่ด้วย Gemini AI'}</span>
                      </button>
                    )}
                  </div>
                  <textarea
                    id="approved-en"
                    rows={5}
                    disabled={!canModify}
                    value={approvedEn}
                    onChange={(e) => setApprovedEn(e.target.value)}
                    placeholder="กรอกหรือตรวจแก้รายงานภาษาอังกฤษ..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#005CA9] focus:outline-none disabled:bg-slate-50"
                  />
                  {currentCard.translation_draft && currentCard.translation_draft !== approvedEn && (
                    <div className="text-[11px] text-slate-500">
                      ฉบับร่างเดิมจาก AI: <span className="italic">{currentCard.translation_draft}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Classification & Risk Controls (Human Final Decision) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                <div>
                  <label htmlFor="sshe-cat" className="block text-xs font-semibold text-slate-700 mb-1">
                    หมวดงาน SSHE {currentCard.suggested_category && `(AI แนะนำ: ${currentCard.suggested_category})`}
                  </label>
                  <select
                    id="sshe-cat"
                    disabled={!canModify}
                    value={category}
                    onChange={(e) => {
                      const val = e.target.value as SSHECategory;
                      setCategory(val);
                      setAiCatOk(val === currentCard.suggested_category);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#005CA9] focus:outline-none"
                  >
                    {SSHE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="sshe-sev" className="block text-xs font-semibold text-slate-700 mb-1">
                    ระดับความเสี่ยงขั้นสุดท้าย (คนยืนยันเท่านั้น)
                  </label>
                  <select
                    id="sshe-sev"
                    disabled={!canModify}
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as SeverityLevel)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#005CA9] focus:outline-none"
                  >
                    {SEVERITY_LEVELS.map((s) => (
                      <option key={s} value={s}>
                        {s} {currentCard.suggested_severity === s ? '(AI แนะนำ)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* AI Quality Verification Checkboxes (feeds AI Performance Dashboard) */}
              {canModify && (
                <div className="flex flex-wrap items-center gap-5 text-xs text-slate-700 bg-slate-50 rounded-lg px-4 py-2.5 border border-slate-200/80">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={aiTransOk}
                      onChange={(e) => setAiTransOk(e.target.checked)}
                    />
                    <span>คำแปล AI รักษาความหมายครบ (KPI ≥96%)</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={aiCatOk}
                      onChange={(e) => setAiCatOk(e.target.checked)}
                    />
                    <span>หมวดที่ AI แนะนำถูกต้อง (KPI ≥90%)</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer text-red-800">
                    <input
                      type="checkbox"
                      checked={criticalCaught}
                      onChange={(e) => setCriticalCaught(e.target.checked)}
                    />
                    <span>บันทึกข้อผิดพลาดสำคัญที่ดักจับได้ก่อนเผยแพร่</span>
                  </label>
                </div>
              )}

              {/* Optional Return Box */}
              {showReturnBox && canModify && (
                <div className="bg-red-50/70 border border-red-200 rounded-lg p-4 space-y-3">
                  <div className="text-xs font-semibold text-red-900">ระบุช่องและเหตุผลที่ส่งกลับผู้เขียน (สถานะ 05 ส่งกลับ)</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <select
                      value={returnField}
                      onChange={(e) => setReturnField(e.target.value)}
                      className="rounded-md border border-red-200 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    >
                      <option value="ข้อความต้นฉบับ / ความหมายไม่ชัดเจน">ข้อความต้นฉบับ / คลุมเครือ</option>
                      <option value="หมายเลขอุปกรณ์ / ตำแหน่ง">หมายเลขอุปกรณ์ / ตำแหน่ง</option>
                      <option value="การแก้ไขเบื้องต้น (Immediate Action)">การแก้ไขเบื้องต้น</option>
                      <option value="ภาพไม่ชัด / ขอถ่ายใหม่">ภาพไม่ชัด / ขอถ่ายใหม่</option>
                    </select>
                    <input
                      type="text"
                      value={returnReason}
                      onChange={(e) => setReturnReason(e.target.value)}
                      placeholder="ระบุรายละเอียดที่ต้องการให้ผู้เขียนแก้ไข..."
                      className="sm:col-span-2 rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs text-slate-900"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowReturnBox(false)}
                      className="px-3 py-1.5 rounded text-xs text-slate-600 hover:bg-white"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="button"
                      onClick={handleReturn}
                      className="px-4 py-1.5 rounded-md bg-red-700 text-white text-xs font-semibold hover:bg-red-800"
                    >
                      ยืนยันส่งกลับแก้ไข
                    </button>
                  </div>
                </div>
              )}

              {/* Primary Review Action Buttons */}
              {canModify && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setShowReturnBox((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    ส่งกลับแก้ไข (05)
                  </button>

                  <button
                    type="button"
                    onClick={handleApprove}
                    className="medco-btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-xs font-semibold whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    รับรองบัตรและซิงก์ชีต (06 อนุมัติบัตร)
                  </button>
                </div>
              )}
            </div>

            {/* Separate Follow-up Actions Panel (Blueprint Page 2 & 5: Card Approval != Action Closure) */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-[#005CA9]" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    งานแก้ไขติดตามผล (Actions ของ {currentCard.soc_id}) — {cardActions.length} งาน
                  </h3>
                </div>
                <span className="text-[11px] text-slate-500">
                  การอนุมัติบัตรและการปิดงานแก้ไขแยกสถานะและเวลากัน (ซิงก์ลงแท็บ Actions)
                </span>
              </div>

              {cardActions.length > 0 ? (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {cardActions.map((act) => (
                    <div key={act.action_id} className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-slate-900">{act.action_id}</span>
                          <span className="text-slate-300">·</span>
                          <span className="text-slate-600">ผู้รับผิดชอบ: {act.owner}</span>
                          <span className="text-slate-300">·</span>
                          <span className="font-mono tabular-nums text-slate-600">กำหนดเสร็จ: {act.due_date}</span>
                        </div>
                        <p className="text-slate-800">{act.description}</p>
                        {act.evidence && (
                          <p className="text-[11px] text-emerald-800">หลักฐาน: {act.evidence}</p>
                        )}
                      </div>
                      {canModify && (
                        <select
                          value={act.status}
                          onChange={(e) => {
                            const next = e.target.value as ActionStatus;
                            updateActionStatus(
                              act.action_id,
                              next,
                              next === 'Closed' && !act.evidence
                                ? 'ผู้รับผิดชอบส่งภาพยืนยันและ SSHE ตรวจรับรองแล้ว'
                                : undefined
                            );
                          }}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
                        >
                          <option value="Open">Open</option>
                          <option value="In Progress">In Progress</option>
                          <option value="Pending Verify">Pending Verify</option>
                          <option value="Closed">Closed (รับรองแล้ว)</option>
                        </select>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">ยังไม่มีงานแก้ไขค้างสำหรับบัตรนี้</p>
              )}

              {canModify && (
                <form onSubmit={handleAddAction} className="space-y-2.5 pt-2 border-t border-slate-100">
                  <input
                    type="text"
                    value={actionDesc}
                    onChange={(e) => setActionDesc(e.target.value)}
                    placeholder="เพิ่มงานแก้ไขใหม่ (เช่น เปลี่ยนสลิงและตรวจรหัสสี)..."
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-[#005CA9] focus:outline-none"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <input
                      type="text"
                      value={actionOwner}
                      onChange={(e) => setActionOwner(e.target.value)}
                      placeholder="ผู้รับผิดชอบ"
                      className="sm:col-span-6 rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-[#005CA9] focus:outline-none"
                    />
                    <input
                      type="date"
                      value={actionDue}
                      onChange={(e) => setActionDue(e.target.value)}
                      className="sm:col-span-4 rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-[#005CA9] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-md bg-slate-900 text-white py-1.5 px-3 text-xs font-medium hover:bg-slate-800 whitespace-nowrap"
                      aria-label="เพิ่มงานแก้ไข"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      เพิ่มงาน
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Revision Audit History */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-800">ประวัติการเปลี่ยนสถานะและรุ่นข้อมูล (Audit Trail)</h3>
              <div className="space-y-1.5 text-xs">
                {currentCard.history.map((h, i) => (
                  <div key={i} className="flex flex-wrap items-baseline gap-2 text-slate-600">
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">{formatThaiDateTime(h.timestamp)}</span>
                    <span className="font-mono text-[11px] font-semibold text-slate-800">r{h.revision}</span>
                    <span className="font-medium text-slate-900">{h.actor}</span>
                    <span>— {h.note || h.action}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-10 text-center text-xs text-slate-500">
            เลือกรายการบัตรทางด้านซ้ายเพื่อเริ่มตรวจสอบ
          </div>
        )}
      </div>

      {/* Original Card Photo Lightbox Modal */}
      {lightboxOpen && effectiveImageUrl && currentCard && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
          onClick={() => setLightboxOpen(false)}
        >
          <div
            className="relative max-w-4xl w-full bg-white rounded-xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#0B1E33] text-white px-4 py-3 flex items-center justify-between text-xs">
              <span className="font-mono font-semibold">
                {currentCard.soc_id} — ภาพต้นฉบับบัตร SOC
              </span>
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                className="p-1 text-slate-300 hover:text-white"
                aria-label="ปิดภาพขยาย"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-100 max-h-[80vh] overflow-auto flex justify-center">
              <img
                src={effectiveImageUrl}
                alt={`ภาพต้นฉบับขยาย ${currentCard.soc_id}`}
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[74vh] object-contain rounded bg-white shadow-sm"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
