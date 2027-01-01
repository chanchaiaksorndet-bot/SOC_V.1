import React, { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  FilePlus2,
  Lock,
  Shield,
  ShieldCheck,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { useSocStore } from '../context/SocStore';
import { LanguageSwitcher, useUiLanguage } from '../lib/i18n';
import { ThemeToggle } from '../lib/theme';
import type { RoutePath } from '../types/soc';

interface WelcomePortalProps {
  onEnter: (targetRoute?: RoutePath) => void;
}

export default function WelcomePortal({ onEnter }: WelcomePortalProps) {
  const { uiLang } = useUiLanguage();
  const { storageMode, storageBackend, loginWithPassword, isAuthenticatedSession } = useSocStore();

  const [portalTab, setPortalTab] = useState<'portal' | 'signin'>(
    storageMode === 'postgres' && isAuthenticatedSession ? 'portal' : 'portal'
  );
  const [email, setEmail] = useState('napawan@rig-alpha.offshore.local');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const copy =
    uiLang === 'en'
      ? {
          eyebrow: 'OFFSHORE DRILLING · SSHE DIGITAL PLATFORM',
          headline: 'Safety observations, captured in seconds.',
          subhead:
            'Handwriting OCR, contextual TH/EN/MS translation, Negation Safety Guards, and SHA-256 report approval — built for MM-434 offshore crews and executive control rooms.',
          pillars: [
            {
              title: 'Multilingual AI OCR & Glossary',
              desc: 'Transcribes paper cards & screen handwriting accurately with zero guessing.',
            },
            {
              title: 'Human-in-the-Loop Safety Gates',
              desc: 'T02 Negation Guard blocks dropped “not yet / no” before SSHE approval.',
            },
            {
              title: 'Offline-Ready Field PWA',
              desc: 'IndexedDB drafts auto-sync with idempotent UUID protection on weak links.',
            },
          ],
          tabQuick: 'Quick Access',
          tabSignIn: 'JWT Sign In',
          welcomeHeading: 'Welcome to SMART SOC',
          welcomeDesc: 'Choose your workspace or sign in with your corporate account.',
          enterField: 'Field Crew — Create SOC Card',
          enterFieldSub: 'Quick templates, voice dictation, camera & handwriting pad',
          enterDash: 'Executive & SSHE Dashboard',
          enterDashSub: 'Live PostgreSQL telemetry, PTW, Audit & Pilot UAT',
          emailLabel: 'Corporate Email',
          passwordLabel: 'Password',
          passwordPlaceholder: 'Enter account password',
          signInBtn: 'Sign in & Enter Workspace',
          signingIn: 'Signing in...',
          storageNote:
            storageMode === 'postgres'
              ? `Connected: PostgreSQL · ${storageBackend === 's3' ? 'Private S3 Storage' : 'Private Storage'}`
              : 'Demo / Offline-Ready Workspace',
        }
      : uiLang === 'ja'
      ? {
          eyebrow: 'オフショア掘削 · SSHE デジタルプラットフォーム',
          headline: '安全観察カードを、数秒で正確に。',
          subhead:
            '多言語AI手書きOCR・文脈翻訳・否定語セーフティガード(T02)・SHA-256承認ゲートを備えた、MM-434向けの次世代SSHE基盤です。',
          pillars: [
            {
              title: '多言語 AI OCR & SSHE 用語集',
              desc: '紙カードや手書き入力を推測せずに正確に文字起こしします。',
            },
            {
              title: 'ヒューマン承認セーフティゲート',
              desc: 'T02否定語ガードが誤訳を防ぎ、SSHE承認後にレポート配信します。',
            },
            {
              title: 'オフライン対応フィールドPWA',
              desc: '通信断でもIndexedDBに保存し、再接続時に重複なく自動同期します。',
            },
          ],
          tabQuick: 'クイック開始',
          tabSignIn: 'JWT ログイン',
          welcomeHeading: 'SMART SOC へようこそ',
          welcomeDesc: 'ワークスペースを選択するか、企業アカウントでログインしてください。',
          enterField: '現場クルー — SOCカード作成',
          enterFieldSub: 'テンプレート・音声入力・カメラ・手書き入力',
          enterDash: 'SSHE・経営ダッシュボード',
          enterDashSub: 'リアルタイム統計・PTW・監査・Pilot UAT',
          emailLabel: 'メールアドレス',
          passwordLabel: 'パスワード',
          passwordPlaceholder: 'パスワードを入力',
          signInBtn: 'ログインして開始',
          signingIn: '認証中...',
          storageNote:
            storageMode === 'postgres'
              ? `接続済み: PostgreSQL · ${storageBackend === 's3' ? 'S3 ストレージ' : 'プライベート'}`
              : 'デモ / オフライン対応モード',
        }
      : {
          eyebrow: 'แพลตฟอร์มความปลอดภัยนอกชายฝั่ง · MM-434',
          headline: 'บันทึกบัตร SOC ได้ในไม่กี่วินาที แม่นยำและปลอดภัย',
          subhead:
            'รวม AI อ่านลายมือหลายภาษา แปลบริบทงาน SSHE (ไทย / อังกฤษ / มลายู) ตัวกันคำปฏิเสธตกหล่น (T02) และระบบอนุมัติรายงานด้วยลายนิ้วมือ SHA-256 สำหรับทีมหน้างานและห้องควบคุมผู้บริหาร',
          pillars: [
            {
              title: 'AI OCR + คลังศัพท์เฉพาะ SSHE',
              desc: 'อ่านภาพถ่ายบัตรและลายมือบนจอได้แม่นยำ พร้อมกติกาห้ามเดาคำที่อ่านไม่ออก',
            },
            {
              title: 'ด่านตรวจสอบความปลอดภัยโดยมนุษย์',
              desc: 'T02 Negation Guard ดักคำปฏิเสธตกหล่นก่อนอนุมัติ และล็อก SHA-256 ก่อนส่งเมล',
            },
            {
              title: 'รองรับงานออฟไลน์หน้าแท่น (PWA)',
              desc: 'บันทึกร่างลง IndexedDB และซิงก์อัตโนมัติพร้อมรหัส client_id กันบัตรซ้ำ',
            },
          ],
          tabQuick: 'เข้าใช้งานด่วน',
          tabSignIn: 'เข้าสู่ระบบ (JWT)',
          welcomeHeading: 'ยินดีต้อนรับสู่ SMART SOC',
          welcomeDesc: 'เลือกพื้นที่ทำงานที่ต้องการ หรือเข้าสู่ระบบด้วยบัญชีองค์กรของคุณ',
          enterField: 'หน้างาน — สร้างบัตร SOC',
          enterFieldSub: 'เทมเพลตด่วน 3 ภาษา พูดเพื่อพิมพ์ กล้อง และกระดานลายมือ',
          enterDash: 'แดชบอร์ดผู้บริหาร & SSHE',
          enterDashSub: 'ข้อมูลสด PostgreSQL, PTW, Audit และ Pilot UAT',
          emailLabel: 'อีเมลองค์กร',
          passwordLabel: 'รหัสผ่าน',
          passwordPlaceholder: 'กรอกรหัสผ่านบัญชีผู้ใช้',
          signInBtn: 'เข้าสู่ระบบและเปิดแดชบอร์ด',
          signingIn: 'กำลังยืนยันตัวตน...',
          storageNote:
            storageMode === 'postgres'
              ? `เชื่อมต่อจริง: PostgreSQL · ${storageBackend === 's3' ? 'Private S3 Storage' : 'Private Storage'}`
              : 'พร้อมใช้งานโหมดทดสอบ / ออฟไลน์',
        };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const res = await loginWithPassword(email, password);
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'เข้าสู่ระบบไม่สำเร็จ กรุณาตรวจสอบอีเมลและรหัสผ่าน');
      return;
    }
    setPassword('');
    onEnter('/dashboard');
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F6F8FB] dark:bg-[#060D18] text-[#0B1526] dark:text-slate-100 transition-colors">
      {/* LEFT PANE: MedcoEnergi Architectural Hero Canvas */}
      <section
        className="relative lg:w-[54%] xl:w-[56%] overflow-hidden flex flex-col justify-between p-8 sm:p-12 lg:p-16 text-white"
        style={{
          background:
            'radial-gradient(ellipse 90% 70% at 15% 15%, rgba(28, 130, 219, 0.34), transparent 60%), linear-gradient(155deg, #040C17 0%, #071A32 52%, #004682 100%)',
        }}
      >
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 medco-hero-grid" />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-32 -right-24 w-96 h-96 rounded-full bg-sky-400/15 blur-3xl"
        />

        {/* Top Brand Row */}
        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="inline-flex items-center gap-3.5">
            <div className="bg-white rounded-xl px-3.5 py-2 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.45)]">
              <img
                src="/medco-logo.png"
                alt="MedcoEnergi"
                className="h-9 sm:h-10 w-auto object-contain"
              />
            </div>
            <div className="hidden sm:block">
              <div className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-white">
                <Shield className="w-4 h-4 text-sky-300" />
                <span>SMART SOC</span>
              </div>
              <div className="text-[11px] font-mono text-sky-200/80">RIG MM-434 · SSHE</div>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 backdrop-blur-md text-[11px] font-medium text-sky-100">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            {copy.storageNote}
          </span>
        </div>

        {/* Center Hero Editorial Copy */}
        <div className="relative z-10 my-12 lg:my-0 max-w-xl space-y-7">
          <div className="space-y-4">
            <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-sky-300">
              {copy.eyebrow}
            </div>
            <h1 className="text-3xl sm:text-4xl xl:text-[44px] font-bold leading-[1.16] tracking-[-0.025em] text-white">
              {copy.headline}
            </h1>
            <p className="text-sm sm:text-[15px] text-slate-300/95 leading-relaxed max-w-lg">
              {copy.subhead}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3.5 pt-2">
            {copy.pillars.map((item, idx) => {
              const Icon = idx === 0 ? Sparkles : idx === 1 ? ShieldCheck : WifiOff;
              return (
                <div
                  key={item.title}
                  className="flex items-start gap-3.5 p-3.5 rounded-2xl bg-white/[0.06] border border-white/10 backdrop-blur-md"
                >
                  <div className="p-2 rounded-xl bg-sky-400/15 text-sky-300 shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-[13px] font-semibold text-white">{item.title}</div>
                    <div className="text-[12px] text-slate-300/85 mt-0.5 leading-relaxed">
                      {item.desc}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom Copyright */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-300/75 pt-6 border-t border-white/10">
          <span>Enterprise Offshore Safety Platform</span>
          <span>2026 © CHANCHAI AKSORNDET. All Rights Reserved.</span>
        </div>
      </section>

      {/* RIGHT PANE: Clean Executive Access & Login Surface */}
      <section className="flex-1 flex flex-col justify-between p-6 sm:p-10 lg:p-14">
        {/* Top Controls: Language & Control Room Dark Toggle */}
        <div className="flex items-center justify-end gap-2.5">
          <ThemeToggle />
          <LanguageSwitcher />
        </div>

        {/* Center Action Card */}
        <div className="w-full max-w-[440px] mx-auto my-10">
          <div className="medco-surface rounded-3xl p-7 sm:p-8 space-y-6">
            <div className="space-y-1.5">
              <h2 className="text-xl font-bold tracking-[-0.02em] text-[#0B1526] dark:text-white">
                {copy.welcomeHeading}
              </h2>
              <p className="text-xs sm:text-[13px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {copy.welcomeDesc}
              </p>
            </div>

            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-900/[0.045] dark:bg-white/[0.06] border border-slate-900/[0.04] dark:border-white/[0.07]">
              <button
                type="button"
                onClick={() => setPortalTab('portal')}
                className={`py-2 px-3 rounded-xl text-xs font-semibold transition-all ${
                  portalTab === 'portal'
                    ? 'bg-white dark:bg-slate-800 text-[#005CA9] dark:text-sky-300 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {copy.tabQuick}
              </button>
              <button
                type="button"
                onClick={() => setPortalTab('signin')}
                className={`py-2 px-3 rounded-xl text-xs font-semibold transition-all ${
                  portalTab === 'signin'
                    ? 'bg-white dark:bg-slate-800 text-[#005CA9] dark:text-sky-300 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {copy.tabSignIn}
              </button>
            </div>

            {portalTab === 'portal' ? (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => onEnter('/dashboard')}
                  className="medco-btn-primary w-full flex items-center justify-between gap-3 p-4 rounded-2xl text-left group"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="p-2 rounded-xl bg-white/15 shrink-0">
                      <BarChart3 className="w-4 h-4 text-white" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white">{copy.enterDash}</div>
                      <div className="text-[11px] text-sky-100/90 mt-0.5 leading-snug">
                        {copy.enterDashSub}
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-white shrink-0 transition-transform group-hover:translate-x-0.5" />
                </button>

                <button
                  type="button"
                  onClick={() => onEnter('/user/create')}
                  className="w-full flex items-center justify-between gap-3 p-4 rounded-2xl text-left border border-slate-200/90 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.04] hover:border-[#005CA9]/40 dark:hover:border-sky-400/40 hover:bg-[#EDF5FC]/60 dark:hover:bg-white/[0.08] transition-all group"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="p-2 rounded-xl bg-[#EDF5FC] dark:bg-sky-500/15 text-[#005CA9] dark:text-sky-300 shrink-0">
                      <FilePlus2 className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#0B1526] dark:text-white">
                        {copy.enterField}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                        {copy.enterFieldSub}
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 dark:text-slate-400 group-hover:text-[#005CA9] dark:group-hover:text-sky-300 shrink-0 transition-all group-hover:translate-x-0.5" />
                </button>
              </div>
            ) : (
              <form onSubmit={handleSignIn} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {copy.emailLabel}
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-white/12 bg-white dark:bg-[#081221] px-3.5 py-2.5 text-xs text-slate-900 dark:text-white focus:border-[#005CA9] focus:ring-2 focus:ring-[#005CA9]/15 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {copy.passwordLabel}
                  </label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={copy.passwordPlaceholder}
                    className="w-full rounded-xl border border-slate-200 dark:border-white/12 bg-white dark:bg-[#081221] px-3.5 py-2.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#005CA9] focus:ring-2 focus:ring-[#005CA9]/15 focus:outline-none"
                  />
                </div>

                {error && (
                  <div className="rounded-xl bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-400/30 px-3 py-2 text-xs text-red-800 dark:text-red-300">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="medco-btn-primary w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-full text-xs font-semibold disabled:opacity-50"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>{busy ? copy.signingIn : copy.signInBtn}</span>
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Subtle Bottom Meta */}
        <div className="text-center text-[11px] text-slate-400 dark:text-slate-500">
          RBAC Protected · Private S3 Storage · Zero-Data-Loss Offline Sync
        </div>
      </section>
    </div>
  );
}
