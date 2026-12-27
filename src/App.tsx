import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  CheckSquare,
  ClipboardCheck,
  Database,
  FilePlus2,
  FileSpreadsheet,
  History,
  KeyRound,
  LogIn,
  LogOut,
  Menu,
  Plus,
  Settings,
  Shield,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { SocProvider, useSocStore } from './context/SocStore';
import { DEMO_USERS } from './data/seedData';
import { fetchApiHealth, getStoredPasscode, setStoredPasscode } from './lib/api';
import type { RoutePath } from './types/soc';
import UserCreatePage from './pages/UserCreatePage';
import UserReviewPage from './pages/UserReviewPage';
import UserHistoryPage from './pages/UserHistoryPage';
import AdminReviewPage from './pages/AdminReviewPage';
import AdminReportsPage from './pages/AdminReportsPage';
import AdminSettingsPage from './pages/AdminSettingsPage';
import DashboardPage from './pages/DashboardPage';
import ErrorBoundary from './components/ErrorBoundary';

interface NavItem {
  path: RoutePath;
  label: string;
  group: 'field' | 'sshe' | 'exec';
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { path: '/user/create', label: 'สร้างบัตร SOC', group: 'field', icon: FilePlus2 },
  { path: '/user/review', label: 'ยืนยันต้นฉบับ', group: 'field', icon: CheckSquare },
  { path: '/user/history', label: 'ประวัติและร่างรอส่ง', group: 'field', icon: History },
  { path: '/admin/review', label: 'ตรวจรับรอง SSHE', group: 'sshe', icon: ClipboardCheck },
  { path: '/admin/reports', label: 'รายงานและชีต', group: 'sshe', icon: FileSpreadsheet },
  { path: '/admin/settings', label: 'ตั้งค่าและคลังศัพท์', group: 'sshe', icon: Settings },
  { path: '/dashboard', label: 'แดชบอร์ด SSHE & AI', group: 'exec', icon: BarChart3 },
];

const ROUTE_TITLES: Record<RoutePath, string> = {
  '/user/create': 'พนักงาน / สร้างบัตร SOC',
  '/user/review': 'พนักงาน / ยืนยันต้นฉบับ',
  '/user/history': 'พนักงาน / ประวัติและร่างรอส่ง',
  '/admin/review': 'SSHE / ตรวจรับรองบัตร',
  '/admin/reports': 'SSHE / รายงานและ Google Sheets',
  '/admin/settings': 'ผู้ดูแล / ตั้งค่าและคลังศัพท์',
  '/dashboard': 'ภาพรวม / แดชบอร์ด SSHE และ AI KPI',
};

function WorkspaceShell() {
  const {
    route,
    setRoute,
    activeUser,
    setActiveUserById,
    isOfflineSimulated,
    setIsOfflineSimulated,
    isDeviceOffline,
    isSyncingDrafts,
    autoSyncNotice,
    clearAutoSyncNotice,
    storageMode,
    storageBackend,
    isAuthenticatedSession,
    loginWithPassword,
    logoutSession,
    cards,
    drafts,
    canAccessCard,
  } = useSocStore();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [passcodeRequired, setPasscodeRequired] = useState(false);
  const [apiPasscode, setApiPasscode] = useState(() => getStoredPasscode());
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [loginEmail, setLoginEmail] = useState('napawan@rig-alpha.offshore.local');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginBusy(true);
    setLoginError('');
    const res = await loginWithPassword(loginEmail, loginPassword);
    setLoginBusy(false);
    if (!res.ok) {
      setLoginError(res.error || 'เข้าสู่ระบบไม่สำเร็จ');
      return;
    }
    setLoginPassword('');
    setShowLoginModal(false);
  };

  useEffect(() => {
    let active = true;
    fetchApiHealth().then((info) => {
      if (active && info?.passcode_required) {
        setPasscodeRequired(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const pendingConfirmCount = cards.filter(
    (c) => (c.status === '03_pending_confirm' || c.status === '05_returned') && canAccessCard(c).allowed
  ).length;
  const pendingSsheCount = cards.filter(
    (c) => c.status === '04_pending_review' && canAccessCard(c).allowed
  ).length;

  const getCountForRoute = (p: RoutePath): number | null => {
    if (p === '/user/review' && pendingConfirmCount > 0) return pendingConfirmCount;
    if (p === '/user/history' && drafts.length > 0) return drafts.length;
    if (p === '/admin/review' && pendingSsheCount > 0) return pendingSsheCount;
    return null;
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-[#0C1D30] text-slate-200">
      {/* Brand Wordmark */}
      <div className="h-14 px-5 flex items-center justify-between border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Shield className="w-5 h-5 text-[#D95D18] shrink-0" />
          <span className="font-bold text-base tracking-tight text-white whitespace-nowrap">SMART SOC</span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1 text-slate-400 hover:text-white"
          aria-label="ปิดเมนู"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {(
          [
            { key: 'exec', heading: 'ภาพรวมและตัวชี้วัด' },
            { key: 'field', heading: 'หน้าพนักงาน (ทั้ง 2 กะ)' },
            { key: 'sshe', heading: 'SSHE และผู้ดูแลระบบ' },
          ] as const
        ).map((section) => (
          <div key={section.key} className="space-y-1">
            <div className="px-3 pb-1 text-[11px] font-medium text-slate-400">{section.heading}</div>
            {NAV_ITEMS.filter((i) => i.group === section.key).map((item) => {
              const Icon = item.icon;
              const active = route === item.path;
              const count = getCountForRoute(item.path);
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => {
                    setRoute(item.path);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md text-xs font-medium transition-colors ${
                    active
                      ? 'bg-white/12 text-white'
                      : 'text-slate-300 hover:bg-white/6 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#F59E0B]' : 'text-slate-400'}`} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {count !== null && (
                    <span className="font-mono text-[11px] tabular-nums text-amber-300 shrink-0">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Active Role / Offshore Rig Context Footer */}
      <div className="p-4 border-t border-white/10 space-y-2.5 text-xs">
        <div className="flex items-center justify-between text-[11px]">
          <span className="inline-flex items-center gap-1.5 text-slate-400">
            <Database className="w-3.5 h-3.5" />
            ฐานข้อมูล / ไฟล์
          </span>
          <span
            className={`font-mono font-medium ${
              storageMode === 'postgres' ? 'text-emerald-300' : 'text-slate-400'
            }`}
          >
            {storageMode === 'postgres'
              ? `PG · ${storageBackend === 's3' ? 'S3' : 'Priv'}`
              : 'Demo Memory'}
          </span>
        </div>
        {storageMode === 'postgres' && (
          isAuthenticatedSession ? (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-emerald-500/15 border border-emerald-400/30 text-[11px] text-emerald-200">
              <span className="truncate">JWT: {activeUser.name}</span>
              <button
                type="button"
                onClick={() => void logoutSession()}
                className="inline-flex items-center gap-1 text-emerald-100 hover:text-white shrink-0"
                title="ออกจากระบบ"
              >
                <LogOut className="w-3 h-3" />
                ออก
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowLoginModal(true)}
              className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#D95D18]/20 border border-[#D95D18]/50 text-amber-200 hover:bg-[#D95D18]/30 text-xs font-medium"
            >
              <LogIn className="w-3.5 h-3.5" />
              เข้าสู่ระบบ (JWT Auth)
            </button>
          )
        )}
        {!isAuthenticatedSession && (
          <div>
            <label htmlFor="role-switcher" className="block text-[11px] text-slate-400 mb-1">
              สลับบทบาททดสอบ (RBAC / T04)
            </label>
            <select
              id="role-switcher"
              value={activeUser.id}
              onChange={(e) => setActiveUserById(e.target.value)}
              className="w-full rounded-md border border-white/15 bg-[#122943] px-2.5 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
            >
              {DEMO_USERS.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.roleLabelTh} ({u.siteLabel})
                </option>
              ))}
            </select>
          </div>
        )}

        <button
          type="button"
          onClick={() => setIsOfflineSimulated(!isOfflineSimulated)}
          className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border text-xs font-medium transition-colors ${
            isOfflineSimulated
              ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
              : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
          }`}
        >
          <span className="flex items-center gap-2 truncate">
            {isOfflineSimulated ? <WifiOff className="w-3.5 h-3.5 shrink-0" /> : <Wifi className="w-3.5 h-3.5 shrink-0" />}
            <span className="truncate">
              {isOfflineSimulated ? 'สัญญาณขาด (Offline T03)' : 'เครือข่ายปกติ (Online)'}
            </span>
          </span>
        </button>

        {passcodeRequired && (
          <div>
            <label htmlFor="ai-passcode" className="flex items-center gap-1 text-[11px] text-amber-300 mb-1">
              <KeyRound className="w-3 h-3" />
              รหัสผ่านสิทธิ์ AI (Passcode)
            </label>
            <input
              id="ai-passcode"
              type="password"
              value={apiPasscode}
              onChange={(e) => {
                setApiPasscode(e.target.value);
                setStoredPasscode(e.target.value);
              }}
              placeholder="กรอกรหัสผ่านทีมทดสอบ"
              className="w-full rounded-md border border-white/15 bg-[#122943] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-400 focus:border-amber-400 focus:outline-none"
            />
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F6F8FA] text-[#0F172A]">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-[256px] shrink-0 border-r border-slate-200 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[272px] max-w-[82vw] h-full shadow-xl">{renderSidebarContent()}</div>
          <button
            type="button"
            className="flex-1 bg-slate-950/50"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="ปิดเมนู"
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean SaaS Top Bar: Breadcrumb on left + 1 Primary CTA on right */}
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50"
              aria-label="เปิดเมนู"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm font-medium text-slate-800 truncate">
              <span className="text-slate-400 font-normal">SMART SOC / </span>
              <span>{ROUTE_TITLES[route]}</span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <span className="hidden md:inline text-xs text-slate-500 truncate max-w-[240px]">
              {activeUser.name}
            </span>
            <button
              type="button"
              onClick={() => setRoute('/user/create')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D95D18] text-white text-xs font-semibold hover:bg-[#BF4E10] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              สร้างบัตร SOC
            </button>
          </div>
        </header>

        {/* Active Page Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1320px] w-full mx-auto space-y-4">
          {isDeviceOffline && (
            <div className="rounded-lg bg-amber-50 border border-amber-300 px-4 py-2.5 text-xs text-amber-950 flex items-center gap-2">
              <WifiOff className="w-4 h-4 text-amber-700 shrink-0" />
              <span>อุปกรณ์ออฟไลน์อยู่ — สามารถสร้างบัตรและบันทึกร่างลง IndexedDB ได้ ระบบจะซิงก์ขึ้นเซิร์ฟเวอร์อัตโนมัติเมื่อสัญญาณกลับมา</span>
            </div>
          )}
          {autoSyncNotice && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs text-emerald-950 flex items-center justify-between gap-3">
              <span>{isSyncingDrafts ? 'กำลังซิงก์ร่างออฟไลน์...' : autoSyncNotice}</span>
              <button
                type="button"
                onClick={clearAutoSyncNotice}
                className="text-emerald-800 hover:underline shrink-0"
              >
                ปิด
              </button>
            </div>
          )}
          {route === '/user/create' && <UserCreatePage />}
          {route === '/user/review' && <UserReviewPage />}
          {route === '/user/history' && <UserHistoryPage />}
          {route === '/admin/review' && <AdminReviewPage />}
          {route === '/admin/reports' && <AdminReportsPage />}
          {route === '/admin/settings' && <AdminSettingsPage />}
          {route === '/dashboard' && <DashboardPage />}
        </main>
      </div>

      {/* Real JWT Authentication Modal */}
      {showLoginModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-lg border border-slate-200 shadow-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">เข้าสู่ระบบบัญชีองค์กร (JWT Auth)</h2>
              <button
                type="button"
                onClick={() => setShowLoginModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
                aria-label="ปิดหน้าต่าง"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              ระบบตรวจสอบรหัสผ่านด้วย <span className="font-mono">scrypt</span> และออก Session แบบ HttpOnly JWT Cookie เพื่อบังคับสิทธิ์ RBAC และขอบเขตแท่นที่ฝั่งเซิร์ฟเวอร์
            </p>
            <form onSubmit={handleLoginSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">อีเมลบัญชี</label>
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F2942] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">รหัสผ่าน</label>
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="กรอกรหัสผ่าน"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F2942] focus:outline-none"
                />
              </div>
              {loginError && (
                <div className="rounded bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800">
                  {loginError}
                </div>
              )}
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowLoginModal(false)}
                  className="px-3.5 py-2 rounded-md border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={loginBusy}
                  className="px-4 py-2 rounded-md bg-[#0F2942] text-white text-xs font-semibold hover:bg-[#163858] disabled:opacity-50"
                >
                  {loginBusy ? 'กำลังตรวจสอบ...' : 'เข้าสู่ระบบ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SocProvider>
        <WorkspaceShell />
      </SocProvider>
    </ErrorBoundary>
  );
}
