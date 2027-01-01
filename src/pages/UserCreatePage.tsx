import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileText,
  Mic,
  MicOff,
  PenTool,
  Save,
  Send,
  Sparkles,
  Upload,
  WifiOff,
  Zap,
} from 'lucide-react';
import { useSocStore } from '../context/SocStore';
import { useUiLanguage } from '../lib/i18n';
import type { InputMethod, LanguageCode, ShiftCode } from '../types/soc';
import { generateUUID } from '../lib/cer';
import {
  FIELD_QUICK_TEMPLATES,
  QUICK_IMMEDIATE_ACTIONS,
  speechLocaleForLanguage,
} from '../lib/fieldTemplates';
import { SAMPLE_CARD_SPECS, renderSampleCardDataUrl } from '../lib/sampleCards';
import HandwritingCanvas from '../components/HandwritingCanvas';

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

async function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('อ่านไฟล์ภาพไม่สำเร็จ'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1280;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => resolve(reader.result as string);
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

export default function UserCreatePage() {
  const { t } = useUiLanguage();
  const {
    activeUser,
    locations,
    isOfflineSimulated,
    submitCard,
    saveOfflineDraft,
    setRoute,
  } = useSocStore();

  const userSiteId = activeUser.siteId === 'ALL' ? 'MM-434' : activeUser.siteId;
  const siteLocations = useMemo(
    () => locations.filter((l) => l.siteId === userSiteId),
    [locations, userSiteId]
  );

  const [language, setLanguage] = useState<LanguageCode>('th');
  const [shift, setShift] = useState<ShiftCode>(activeUser.shift);
  const [zoneGroup, setZoneGroup] = useState<'Rig' | 'รอบแท่น' | 'Supply Vessel'>('Rig');
  const zoneSubAreas = useMemo(
    () => siteLocations.filter((l) => l.zoneGroup === zoneGroup),
    [siteLocations, zoneGroup]
  );
  const [locationId, setLocationId] = useState<string>(siteLocations[0]?.id || 'LOC-A-PD01');
  const [inputMethod, setInputMethod] = useState<InputMethod>('photo');

  const [clientId, setClientId] = useState<string>(() => generateUUID());
  const [imageDataUrl, setImageDataUrl] = useState<string>('');
  const [fileName, setFileName] = useState<string>('');
  const [pdfWarning, setPdfWarning] = useState<string>('');
  const [rawText, setRawText] = useState<string>('');
  const [immediateAction, setImmediateAction] = useState<string>('');
  const [runAiOcr, setRunAiOcr] = useState<boolean>(true);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [speechError, setSpeechError] = useState('');
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'warning' | 'error'; message: string; socId?: string } | null>(null);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const toggleVoiceDictation = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSpeechError('เบราว์เซอร์นี้ไม่รองรับการพิมพ์ด้วยเสียง');
      return;
    }
    setSpeechError('');
    const rec = new Ctor();
    rec.lang = speechLocaleForLanguage(language);
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const chunks: string[] = [];
      for (let i = 0; i < ev.results.length; i++) {
        const alt = ev.results[i]?.[0];
        if (alt?.transcript) chunks.push(alt.transcript.trim());
      }
      const spoken = chunks.join(' ').trim();
      if (spoken) {
        setRawText((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
      }
    };
    rec.onerror = (ev) => {
      setIsListening(false);
      if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
        setSpeechError(`ไม่สามารถรับเสียงได้ (${ev.error || 'unknown'})`);
      }
    };
    rec.onend = () => {
      setIsListening(false);
    };
    recognitionRef.current = rec;
    setIsListening(true);
    rec.start();
  };

  const applyQuickTemplate = (tplId: string) => {
    const tpl = FIELD_QUICK_TEMPLATES.find((item) => item.id === tplId);
    if (!tpl) return;
    setInputMethod('smart_form');
    setRawText(tpl.observation[language]);
    setImmediateAction(tpl.immediateAction[language]);
    setFeedback({
      type: 'success',
      message: `เติมข้อความต้นแบบ "${tpl.label[language]}" แล้ว — สามารถปรับแก้รายละเอียดเฉพาะจุดก่อนกดส่งได้ทันที`,
    });
  };

  const effectiveLocationId = zoneSubAreas.some((l) => l.id === locationId)
    ? locationId
    : zoneSubAreas[0]?.id || siteLocations[0]?.id || '';

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPdfWarning('');
    setFileName(file.name);

    if (file.type === 'application/pdf') {
      setInputMethod('pdf');
      setPdfWarning('ตรวจพบไฟล์ PDF: พิมพ์เขียวกำหนด 1 บัตรต่อรายการ หาก PDF มีหลายบัตรกรุณาแยกหน้าก่อนส่ง');
      const reader = new FileReader();
      reader.onload = () => setImageDataUrl(reader.result as string);
      reader.readAsDataURL(file);
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setFeedback({ type: 'error', message: 'ขนาดไฟล์เกิน 10 MB กรุณาเลือกรูปใหม่' });
      return;
    }

    try {
      const compressed = await compressImageFile(file);
      setImageDataUrl(compressed);
      setFeedback(null);
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ได้' });
    }
  };

  const handleLoadSampleCard = (specId: string) => {
    const spec = SAMPLE_CARD_SPECS.find((s) => s.id === specId);
    if (!spec) return;
    const pngUrl = renderSampleCardDataUrl(spec);
    setInputMethod('photo');
    setLanguage(spec.language);
    setShift(spec.shift);
    setImageDataUrl(pngUrl);
    setFileName(`${spec.id}.png (ภาพบัตรจำลองสำหรับทดสอบ AI OCR)`);
    setRawText('');
    setImmediateAction('');
    setRunAiOcr(true);
    setFeedback({
      type: 'success',
      message: `โหลดภาพบัตรตัวอย่าง "${spec.label}" แล้ว — กด "ส่งบัตรและอ่านข้อความด้วย AI" เพื่อทดสอบ Gemini OCR จริง`,
    });
  };

  const handleSaveDraftManually = () => {
    const draft = saveOfflineDraft({
      client_id: clientId,
      site_id: userSiteId,
      location_id: effectiveLocationId,
      shift,
      language,
      input_method: inputMethod,
      observed_at: new Date().toISOString(),
      author_id: activeUser.id,
      author_name: activeUser.name,
      raw_text: rawText,
      immediate_action: immediateAction,
      image_data_url: imageDataUrl || undefined,
      file_count: imageDataUrl ? 1 : 0,
    });
    setFeedback({
      type: 'warning',
      message: `บันทึกร่างลงอุปกรณ์แล้ว (รหัสร่าง ${draft.client_id.slice(0, 8)} • สถานะ: ยังไม่ถึงระบบ) สามารถเปิดส่งต่อได้ที่หน้า "ประวัติและร่างรอส่ง"`,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (inputMethod === 'smart_form' && !rawText.trim()) {
      setFeedback({ type: 'error', message: 'กรุณากรอกรายละเอียดข้อสังเกตในช่อง Smart Form' });
      return;
    }
    if (inputMethod !== 'smart_form' && !imageDataUrl && !rawText.trim()) {
      setFeedback({
        type: 'error',
        message: 'กรุณาแนบภาพบัตร เลือกภาพตัวอย่าง เขียนลายมือบนจอ หรือพิมพ์ข้อความก่อนส่ง',
      });
      return;
    }

    setIsSubmitting(true);
    const result = await submitCard({
      client_id: clientId,
      location_id: effectiveLocationId,
      shift,
      language,
      input_method: inputMethod,
      observed_at: new Date().toISOString(),
      raw_text: rawText,
      immediate_action: immediateAction,
      image_data_url: imageDataUrl || undefined,
      file_count: imageDataUrl ? 1 : 0,
      runAiOcr: inputMethod !== 'smart_form' && runAiOcr && Boolean(imageDataUrl),
    });
    setIsSubmitting(false);

    if (result.saved_offline) {
      setFeedback({
        type: 'warning',
        message: result.error || 'สัญญาณขาด — เก็บร่างไว้ในอุปกรณ์แล้ว (ยังไม่ถึงระบบ)',
      });
      return;
    }

    if (result.ok && result.soc_id) {
      setFeedback({
        type: result.error ? 'warning' : 'success',
        socId: result.soc_id,
        message: result.idempotent_hit
          ? `Idempotent Check (T03): พบคำขอเดิมแล้ว คืนรหัส ${result.soc_id} โดยไม่สร้างบัตรซ้ำ`
          : result.error
          ? `ออกรหัส ${result.soc_id} แล้ว แต่ AI OCR ขัดข้อง (${result.error}) — ไปที่หน้ายืนยันต้นฉบับเพื่อกรอกหรือส่งคนช่วยอ่าน`
          : `รับบัตรสำเร็จ! ออกรหัส ${result.soc_id} และประมวลผลเสร็จแล้ว กรุณาตรวจสอบและยืนยันต้นฉบับ`,
      });
      // Reset client_id for the next distinct card
      setClientId(generateUUID());
    } else {
      setFeedback({ type: 'error', message: result.error || 'ไม่สามารถส่งบัตรได้' });
    }
  };

  if (activeUser.role === 'it_settings') {
    return (
      <div className="max-w-3xl bg-white border border-slate-200 rounded-lg p-6">
        <h2 className="text-base font-semibold text-slate-900">สิทธิ์บัญชีปัจจุบันไม่สามารถสร้างบัตร SOC</h2>
        <p className="mt-1.5 text-sm text-slate-600">
          บัญชีผู้ดูแลระบบตั้งค่า (IT Access Admin) ถูกจำกัดสิทธิ์ไว้เฉพาะหน้าตั้งค่าเพื่อแยกหน้าที่ความรับผิดชอบ (Separation of Duties) กรุณาสลับบทบาทด้านบนเป็น &ldquo;พนักงานหน้างาน&rdquo; เพื่อทดลองสร้างบัตร
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-5xl space-y-6">
      {/* Urgent Safety Channel Reminder (Blueprint Page 1) */}
      <div className="bg-amber-50/80 border border-amber-200 rounded-lg px-4 py-3 flex items-start gap-3">
        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <p className="text-sm text-amber-950 leading-relaxed">
          <span className="font-semibold">กติกาความปลอดภัยหน้างาน:</span>{' '}
          เมื่อพบอันตรายเร่งด่วน ให้ใช้ช่องทางแจ้งเหตุของแท่นทันทีโดยไม่รอระบบอ่านบัตรหรือการอนุมัติออนไลน์
        </p>
      </div>

      {/* Offline Banner */}
      {isOfflineSimulated && (
        <div className="bg-slate-900 text-white rounded-lg px-4 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-sm">
            <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              โหมดออฟไลน์ทำงานอยู่ — การกดส่งจะเก็บร่างลงอุปกรณ์พร้อมรหัส <span className="font-mono">{clientId.slice(0, 8)}</span> (สถานะ: ยังไม่ถึงระบบ)
            </span>
          </div>
          <button
            type="button"
            onClick={() => setRoute('/user/history')}
            className="text-xs font-medium text-amber-300 hover:text-amber-200 underline whitespace-nowrap"
          >
            {t.pages.userCreate.viewPendingDrafts}
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left column: Context & Input Method */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">{t.pages.userCreate.title}</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {t.pages.userCreate.rigLabel}: {userSiteId} · {t.pages.userCreate.authorLabel}: {activeUser.name} · {t.pages.userCreate.requestIdLabel}: <span className="font-mono">{clientId.slice(0, 8)}</span>
              </p>
            </div>
          </div>

          {/* Step A: Language, Shift, Location Hierarchy */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.pages.userCreate.sourceLanguage}</label>
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { code: 'th', label: 'ไทย' },
                    { code: 'en', label: 'EN' },
                    { code: 'ms', label: 'Melayu' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => setLanguage(item.code)}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      language === item.code
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.pages.userCreate.shiftLabel}</label>
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { code: 'Day', label: t.pages.userCreate.shiftDay },
                    { code: 'Night', label: t.pages.userCreate.shiftNight },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => setShift(item.code)}
                    className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      shift === item.code
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.pages.userCreate.zoneGroupLabel}</label>
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                {(['Rig', 'รอบแท่น', 'Supply Vessel'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setZoneGroup(g)}
                    className={`py-1.5 px-1 text-xs font-medium rounded-md transition-colors truncate ${
                      zoneGroup === g
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {g === 'Supply Vessel' ? 'Vessel' : g}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="sub-area-select" className="block text-xs font-semibold text-slate-700 mb-1.5">
              {t.pages.userCreate.subAreaLabel} ({zoneGroup})
            </label>
            <select
              id="sub-area-select"
              value={effectiveLocationId}
              onChange={(e) => setLocationId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#005CA9] focus:outline-none"
            >
              {zoneSubAreas.length > 0 ? (
                zoneSubAreas.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    [{loc.code}] {loc.subAreaTh} / {loc.subAreaEn} / {loc.subAreaMs}
                  </option>
                ))
              ) : (
                siteLocations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    [{loc.code}] {loc.zoneGroup} — {loc.subAreaTh}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Step B: Input Method Tabs */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-700">{t.pages.userCreate.inputMethodLabel}</label>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'photo', label: t.pages.userCreate.tabPhoto, icon: Camera },
                    { id: 'handwriting', label: t.pages.userCreate.tabHandwriting, icon: PenTool },
                    { id: 'smart_form', label: t.pages.userCreate.tabSmartForm, icon: FileText },
                  ] as const
                ).map((m) => {
                  const Icon = m.icon;
                  const active = inputMethod === m.id || (m.id === 'photo' && inputMethod === 'pdf');
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setInputMethod(m.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Photo / PDF Upload */}
            {(inputMethod === 'photo' || inputMethod === 'pdf') && (
              <div className="space-y-4">
                <div className="border border-dashed border-slate-300 rounded-lg p-5 bg-slate-50/70">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-slate-900">{t.pages.userCreate.uploadHeading}</p>
                      <p className="text-xs text-slate-500">{t.pages.userCreate.uploadSub}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <label className="medco-btn-primary inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap">
                        <Camera className="w-4 h-4" />
                        {t.pages.userCreate.cameraBtn}
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          onChange={handleFileChange}
                          className="sr-only"
                        />
                      </label>
                      <label className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0B1E33] text-white text-xs font-medium hover:bg-[#132E4B] cursor-pointer whitespace-nowrap transition-colors">
                        <Upload className="w-4 h-4" />
                        {t.pages.userCreate.chooseFileBtn}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,application/pdf"
                          onChange={handleFileChange}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  </div>

                  {pdfWarning && (
                    <p className="mt-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                      {pdfWarning}
                    </p>
                  )}

                  {imageDataUrl && (inputMethod === 'photo' || inputMethod === 'pdf') && (
                    <div className="mt-4 space-y-2">
                      <div className="flex items-center justify-between text-xs text-slate-600">
                        <span className="truncate">{fileName || 'ไฟล์ที่เลือกไว้พร้อมส่ง'}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setImageDataUrl('');
                            setFileName('');
                            setPdfWarning('');
                            if (inputMethod === 'pdf') setInputMethod('photo');
                          }}
                          className="text-red-700 hover:underline whitespace-nowrap"
                        >
                          ลบไฟล์
                        </button>
                      </div>
                      {inputMethod === 'photo' ? (
                        <img
                          src={imageDataUrl}
                          alt="ตัวอย่างบัตร SOC ที่เลือก"
                          referrerPolicy="no-referrer"
                          className="w-full max-h-[300px] object-contain rounded border border-slate-200 bg-white"
                        />
                      ) : (
                        <div className="flex items-center gap-2.5 px-3.5 py-3 rounded border border-slate-200 bg-white text-xs text-slate-700">
                          <FileText className="w-4 h-4 text-[#005CA9] shrink-0" />
                          <span className="truncate">เอกสาร PDF พร้อมส่งเข้า AI OCR ({fileName})</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Instant Test Sample Cards */}
                <div className="space-y-2">
                  <p className="text-xs font-medium text-slate-600">
                    หรือโหลดภาพบัตรจำลองสำหรับทดสอบ Gemini Vision OCR ทันที (ไทย / อังกฤษ / มลายู):
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {SAMPLE_CARD_SPECS.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => handleLoadSampleCard(s.id)}
                        className="text-left px-3 py-2.5 rounded-lg border border-slate-200 bg-white hover:border-[#005CA9] hover:bg-slate-50 transition-colors"
                      >
                        <div className="text-xs font-semibold text-slate-900 leading-snug line-clamp-2">{s.label}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5 truncate">{s.area}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Handwriting Canvas */}
            {inputMethod === 'handwriting' && (
              <HandwritingCanvas
                onCapture={(url) => {
                  setImageDataUrl(url);
                  setFileName(url ? 'handwriting_canvas.png' : '');
                }}
              />
            )}

            {/* Quick 1-Tap Offshore Templates (accelerates field entry <= 60s) */}
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Zap className="w-3.5 h-3.5 text-[#D95D18]" />
                  เทมเพลตด่วนหน้างาน (แตะ 1 ครั้ง เติมตามภาษาที่เลือก: {language.toUpperCase()})
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {FIELD_QUICK_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyQuickTemplate(tpl.id)}
                    className={`px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors ${
                      tpl.tone === 'positive'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100'
                        : 'bg-white border-slate-200 text-slate-800 hover:border-[#005CA9] hover:bg-slate-100'
                    }`}
                  >
                    {tpl.label[language]}
                  </button>
                ))}
              </div>
            </div>

            {/* Smart Form / Optional Manual Text + Voice Dictation */}
            <div className="space-y-3">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label htmlFor="obs-text" className="block text-xs font-semibold text-slate-700">
                    {inputMethod === 'smart_form'
                      ? 'รายละเอียดข้อสังเกตความปลอดภัย (จำเป็น)'
                      : 'ข้อความเพิ่มเติม (เว้นว่างได้หากต้องการให้ AI OCR อ่านจากภาพ/ลายมือ)'}
                  </label>
                  {speechSupported && (
                    <button
                      type="button"
                      onClick={toggleVoiceDictation}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
                        isListening
                          ? 'bg-red-600 border-red-600 text-white animate-pulse'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {isListening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5 text-[#D95D18]" />}
                      {isListening ? `กำลังฟังเสียง (${language.toUpperCase()})...` : `พูดเพื่อพิมพ์ (${language.toUpperCase()})`}
                    </button>
                  )}
                </div>
                {speechError && (
                  <p className="mb-1.5 text-xs text-red-700">{speechError}</p>
                )}
                <textarea
                  id="obs-text"
                  rows={3}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder={
                    language === 'th'
                      ? 'เช่น ยังไม่ได้เปลี่ยนสลิงที่ชำรุด บริเวณ Pipe Deck ฝั่งตะวันออก...'
                      : language === 'ms'
                      ? 'Contoh: Tumpahan minyak hidraulik belum dibersihkan...'
                      : 'e.g., Damaged lifting sling on East Pipe Deck has not yet been replaced...'
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#005CA9] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="imm-action" className="block text-xs font-semibold text-slate-700">
                  การจัดการทันทีหน้างาน (Immediate Action)
                </label>
                <input
                  id="imm-action"
                  type="text"
                  value={immediateAction}
                  onChange={(e) => setImmediateAction(e.target.value)}
                  placeholder="เช่น ติดป้าย Do Not Use และกั้นเขตชั่วคราวแล้ว"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#005CA9] focus:outline-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_IMMEDIATE_ACTIONS[language].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setImmediateAction(chip)}
                      className="px-2 py-1 rounded border border-slate-200 bg-slate-50 text-[11px] text-slate-700 hover:bg-slate-100 hover:border-slate-300"
                    >
                      + {chip}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {inputMethod !== 'smart_form' && (
              <label className="flex items-center gap-2 text-xs text-slate-700 select-none cursor-pointer">
                <input
                  type="checkbox"
                  checked={runAiOcr}
                  onChange={(e) => setRunAiOcr(e.target.checked)}
                  className="rounded border-slate-300 text-[#005CA9]"
                />
                <Sparkles className="w-3.5 h-3.5 text-[#D95D18]" />
                <span>เรียก Gemini AI OCR อ่านข้อความจากภาพ/ลายมืออัตโนมัติ (ข้ามได้หากสัญญาณอ่อน)</span>
              </label>
            )}
          </div>

          {/* Feedback Banner */}
          {feedback && (
            <div
              className={`rounded-lg px-4 py-3 text-sm border flex flex-wrap items-center justify-between gap-3 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : feedback.type === 'warning'
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-red-50 border-red-200 text-red-950'
              }`}
            >
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{feedback.message}</span>
              </div>
              {feedback.socId && (
                <button
                  type="button"
                  onClick={() => setRoute('/user/review')}
                  className="px-3 py-1.5 rounded-md bg-[#005CA9] text-white text-xs font-medium hover:bg-[#004A88] whitespace-nowrap"
                >
                  ไปยืนยันต้นฉบับ ({feedback.socId})
                </button>
              )}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={handleSaveDraftManually}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              บันทึกร่างออฟไลน์
            </button>

            <button
              type="submit"
              disabled={isSubmitting}
              className="medco-btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-semibold disabled:opacity-50 whitespace-nowrap"
            >
              <Send className="w-4 h-4" />
              {isSubmitting
                ? 'กำลังส่งและอ่านข้อความด้วย AI...'
                : isOfflineSimulated
                ? 'บันทึกร่างรอส่ง (ออฟไลน์)'
                : inputMethod === 'smart_form'
                ? 'ส่งบัตรและออก SOC ID'
                : 'ส่งบัตรและอ่านข้อความด้วย AI'}
            </button>
          </div>
        </div>

        {/* Right column: Field Workflow Guide */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">เส้นทางของบัตร 1 ใบ (พิมพ์เขียวหน้า 2)</h3>
            <ol className="space-y-2.5 text-xs text-slate-600">
              <li className="flex items-start gap-2.5">
                <span className="font-mono font-semibold text-[#005CA9] whitespace-nowrap shrink-0 w-10">01</span>
                <span><strong className="text-slate-900">ร่าง / รอส่ง:</strong> เลือกกะ พื้นที่ ภาษา ถ่ายภาพ/เขียนบนจอ/Smart Form (ออฟไลน์เก็บลงอุปกรณ์)</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="font-mono font-semibold text-slate-500 whitespace-nowrap shrink-0 w-10">02</span>
                <span><strong className="text-slate-900">รับแล้ว:</strong> ออก <span className="font-mono">SOC ID</span> คงที่ตามรหัสคำขอ (ส่งซ้ำไม่เพิ่มบัตร)</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="font-mono font-semibold text-slate-500 whitespace-nowrap shrink-0 w-10">03</span>
                <span><strong className="text-slate-900">รอยืนยัน:</strong> ผู้เขียนตรวจเทียบภาพต้นฉบับกับข้อความที่ AI อ่านได้ก่อนแปล</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="font-mono font-semibold text-slate-500 whitespace-nowrap shrink-0 w-10">04–06</span>
                <span><strong className="text-slate-900">SSHE ตรวจรับรอง:</strong> ตรวจคำปฏิเสธ จัดหมวด ความเสี่ยง ซิงก์ Sheets และเปิดงานแก้ไข</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="font-mono font-semibold text-slate-500 whitespace-nowrap shrink-0 w-10">07</span>
                <span><strong className="text-slate-900">อนุมัติส่งรายงาน:</strong> Admin ตรวจฉบับจริงและผู้รับก่อนส่งอีเมลทุกฉบับ</span>
              </li>
            </ol>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">กติกาต้นทุนและคุณภาพ AI</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              โหมด <strong>Smart Form</strong> ข้ามขั้น OCR เพื่อประหยัดค่าใช้จ่ายและลด CER เป็น 0% ส่วนโหมดภาพถ่าย/ลายมือจะส่งภาพที่บีบอัดแล้วเข้า Gemini Vision พร้อมคลังศัพท์ SSHE และเก็บผลอ่านครั้งแรกไว้แยกจากฉบับยืนยันเพื่อคำนวณค่า CER จริง
            </p>
          </div>
        </div>
      </form>
    </div>
  );
}
