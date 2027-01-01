import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  BarChart3,
  CheckSquare,
  ClipboardCheck,
  Database,
  FilePlus2,
  FileSpreadsheet,
  History,
  Home,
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
import { LanguageSwitcher, UiLanguageProvider, useUiLanguage } from './lib/i18n';
import { ThemeProvider, ThemeToggle } from './lib/theme';
import type { RoutePath } from './types/soc';
import ErrorBoundary from './components/ErrorBoundary';
import WelcomePortal from './components/WelcomePortal';

const PORTAL_ENTERED_KEY = 'smart_soc_portal_entered';

function shouldShowInitialPortal(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('welcome') === '1') return true;
    // Skip portal when landing directly on a deep workspace link
    if (window.location.pathname !== '/' && window.location.pathname !== '') return false;
    return window.sessionStorage.getItem(PORTAL_ENTERED_KEY) !== '1';
  } catch {
    return false;
  }
}

const UserCreatePage = lazy(() => import('./pages/UserCreatePage'));
const UserReviewPage = lazy(() => import('./pages/UserReviewPage'));
const UserHistoryPage = lazy(() => import('./pages/UserHistoryPage'));
const AdminReviewPage = lazy(() => import('./pages/AdminReviewPage'));
const AdminReportsPage = lazy(() => import('./pages/AdminReportsPage'));
const AdminSettingsPage = lazy(() => import('./pages/AdminSettingsPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));

interface NavItem {
  path: RoutePath;
  group: 'field' | 'sshe' | 'exec';
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { path: '/user/create', group: 'field', icon: FilePlus2 },
  { path: '/user/review', group: 'field', icon: CheckSquare },
  { path: '/user/history', group: 'field', icon: History },
  { path: '/admin/review', group: 'sshe', icon: ClipboardCheck },
  { path: '/admin/reports', group: 'sshe', icon: FileSpreadsheet },
  { path: '/admin/settings', group: 'sshe', icon: Settings },
  { path: '/dashboard', group: 'exec', icon: BarChart3 },
];

function WorkspaceShell() {
  const { t } = useUiLanguage();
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
  const [policyModal, setPolicyModal] = useState<'privacy' | 'cookies' | null>(null);
  const [showWelcome, setShowWelcome] = useState<boolean>(shouldShowInitialPortal);

  const handleEnterFromPortal = (targetRoute?: RoutePath) => {
    try {
      window.sessionStorage.setItem(PORTAL_ENTERED_KEY, '1');
    } catch {
      // ignore storage errors
    }
    if (targetRoute) setRoute(targetRoute);
    setShowWelcome(false);
  };

  const handleOpenWelcome = () => {
    try {
      window.sessionStorage.removeItem(PORTAL_ENTERED_KEY);
    } catch {
      // ignore storage errors
    }
    setShowWelcome(true);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginBusy(true);
    setLoginError('');
    const res = await loginWithPassword(loginEmail, loginPassword);
    setLoginBusy(false);
    if (!res.ok) {
      setLoginError(res.error || t.loginModal.failedDefault);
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
    <div className="flex flex-col h-full bg-white dark:bg-[#091220] text-slate-700 dark:text-slate-300 transition-colors">
      {/* Brand Wordmark + Seamless MedcoEnergi Logo (Light & Dark Adaptive) */}
      <div className="px-5 pt-5 pb-4 border-b border-slate-900/[0.06] dark:border-white/[0.07] shrink-0 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleOpenWelcome}
            title="กลับหน้าต้อนรับ / Welcome Portal"
            className="dark:bg-white dark:rounded-lg dark:px-2.5 dark:py-1 transition-all cursor-pointer"
          >
            <img
              src="/medco-logo.png"
              alt="MedcoEnergi"
              className="h-10 dark:h-8 w-auto object-contain select-none"
            />
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 shrink-0 transition-colors"
            aria-label={t.common.closeMenu}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Shield className="w-3.5 h-3.5 text-[#005CA9] dark:text-sky-400 shrink-0" />
            <span className="font-semibold text-[12px] tracking-[0.02em] text-[#0B1526] dark:text-white whitespace-nowrap">
              SMART SOC
            </span>
          </div>
          <span className="text-[10px] font-mono font-semibold text-[#005CA9] dark:text-sky-300 px-2 py-0.5 rounded-full bg-[#EDF5FC] dark:bg-sky-500/15 border border-[#005CA9]/15 dark:border-sky-400/25 tracking-wide">
            MM-434
          </span>
        </div>
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
        {(
          [
            { key: 'exec', heading: t.navGroups.exec },
            { key: 'field', heading: t.navGroups.field },
            { key: 'sshe', heading: t.navGroups.sshe },
          ] as const
        ).map((section) => (
          <div key={section.key} className="space-y-1">
            <div className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
              {section.heading}
            </div>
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
                  className={`relative w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-[13px] transition-all ${
                    active
                      ? 'bg-[#EDF5FC] dark:bg-sky-500/15 text-[#005CA9] dark:text-sky-300 font-semibold shadow-[inset_0_0_0_1px_rgba(0,92,169,0.12)] dark:shadow-[inset_0_0_0_1px_rgba(56,189,248,0.22)]'
                      : 'text-slate-600 dark:text-slate-300 font-medium hover:bg-slate-900/[0.035] dark:hover:bg-white/[0.055] hover:text-[#0B1526] dark:hover:text-white'
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[#005CA9] dark:bg-sky-400"
                    />
                  )}
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon
                      className={`w-[17px] h-[17px] shrink-0 transition-colors ${
                        active ? 'text-[#005CA9] dark:text-sky-400' : 'text-slate-400 dark:text-slate-500'
                      }`}
                    />
                    <span className="truncate">{t.navItems[item.path]}</span>
                  </span>
                  {count !== null && (
                    <span
                      className={`font-mono text-[11px] font-semibold tabular-nums px-1.5 py-0.5 rounded-full shrink-0 ${
                        active
                          ? 'bg-[#005CA9]/12 dark:bg-sky-400/20 text-[#005CA9] dark:text-sky-200'
                          : 'bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                      }`}
                    >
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
      <div className="p-4 border-t border-slate-900/[0.06] dark:border-white/[0.07] bg-slate-50/70 dark:bg-[#060D18]/75 space-y-2.5 text-xs">
        <button
          type="button"
          onClick={handleOpenWelcome}
          className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 hover:text-[#005CA9] dark:hover:text-sky-300 hover:bg-[#EDF5FC]/50 dark:hover:bg-white/[0.08] text-[11px] font-medium transition-colors"
        >
          <Home className="w-3.5 h-3.5" />
          Welcome Portal
        </button>
        <div className="flex items-center justify-between text-[11px] px-0.5">
          <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-medium">
            <Database className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
            {t.common.databaseFiles}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold px-2 py-0.5 rounded-full ${
              storageMode === 'postgres'
                ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-600/15 dark:ring-emerald-400/25'
                : 'bg-slate-200/70 dark:bg-white/10 text-slate-600 dark:text-slate-300 ring-1 ring-transparent dark:ring-white/10'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                storageMode === 'postgres' ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-slate-400 dark:bg-slate-400'
              }`}
            />
            {storageMode === 'postgres'
              ? `PG · ${storageBackend === 's3' ? 'S3' : 'Priv'}`
              : 'Demo'}
          </span>
        </div>
        {storageMode === 'postgres' && (
          isAuthenticatedSession ? (
            <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200/80 dark:border-emerald-400/25 text-[11px] text-emerald-900 dark:text-emerald-200">
              <span className="truncate font-medium">JWT: {activeUser.name}</span>
              <button
                type="button"
                onClick={() => void logoutSession()}
                className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 hover:text-emerald-950 dark:hover:text-emerald-100 shrink-0 font-semibold"
                title={t.common.signOut}
              >
                <LogOut className="w-3 h-3" />
                {t.common.signOut}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowLoginModal(true)}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-sky-500/15 border border-[#005CA9]/25 dark:border-sky-400/30 text-[#005CA9] dark:text-sky-200 hover:bg-[#EDF5FC] dark:hover:bg-sky-500/25 text-xs font-semibold shadow-2xs transition-colors"
            >
              <LogIn className="w-3.5 h-3.5" />
              {t.common.signInJwt}
            </button>
          )
        )}
        {!isAuthenticatedSession && (
          <div>
            <label htmlFor="role-switcher" className="block text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-400 mb-1 px-0.5">
              {t.common.roleSwitcherLabel}
            </label>
            <select
              id="role-switcher"
              value={activeUser.id}
              onChange={(e) => setActiveUserById(e.target.value)}
              className="w-full rounded-xl border border-slate-200/90 dark:border-white/12 bg-white dark:bg-[#0B1628] px-2.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 shadow-2xs focus:border-[#005CA9] dark:focus:border-sky-400 focus:ring-2 focus:ring-[#005CA9]/15 focus:outline-none transition-shadow"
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
          className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
            isOfflineSimulated
              ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-200 dark:border-amber-400/30 text-amber-900 dark:text-amber-200'
              : 'bg-white dark:bg-emerald-500/10 border-slate-200/90 dark:border-emerald-400/20 text-slate-600 dark:text-emerald-200 hover:bg-slate-50 dark:hover:bg-emerald-500/15 shadow-2xs'
          }`}
        >
          <span className="flex items-center gap-2 truncate">
            {isOfflineSimulated ? (
              <WifiOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            ) : (
              <Wifi className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            )}
            <span className="truncate">
              {isOfflineSimulated ? t.common.offlineSimLabel : t.common.onlineLabel}
            </span>
          </span>
        </button>

        {passcodeRequired && (
          <div>
            <label htmlFor="ai-passcode" className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1 px-0.5">
              <KeyRound className="w-3 h-3 text-[#005CA9] dark:text-sky-400" />
              {t.common.passcodeLabel}
            </label>
            <input
              id="ai-passcode"
              type="password"
              value={apiPasscode}
              onChange={(e) => {
                setApiPasscode(e.target.value);
                setStoredPasscode(e.target.value);
              }}
              placeholder={t.common.passcodePlaceholder}
              className="w-full rounded-xl border border-slate-200/90 dark:border-white/12 bg-white dark:bg-[#0B1628] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 shadow-2xs focus:border-[#005CA9] dark:focus:border-sky-400 focus:ring-2 focus:ring-[#005CA9]/15 focus:outline-none"
            />
          </div>
        )}
      </div>
    </div>
  );

  if (showWelcome) {
    return <WelcomePortal onEnter={handleEnterFromPortal} />;
  }

  return (
    <div className="min-h-screen flex bg-transparent text-[#0B1526] dark:text-[#E6EDF7]">
      {/* Desktop Fixed Sidebar (Light & Dark Adaptive) */}
      <aside className="hidden lg:block w-[262px] shrink-0 border-r border-slate-900/[0.06] dark:border-white/[0.07] bg-white dark:bg-[#091220] sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[276px] max-w-[84vw] h-full shadow-2xl">{renderSidebarContent()}</div>
          <button
            type="button"
            className="flex-1 bg-slate-950/35 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="ปิดเมนู"
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Frosted Glass Top Bar */}
        <header className="h-16 bg-white/80 dark:bg-[#091220]/82 backdrop-blur-xl border-b border-slate-900/[0.06] dark:border-white/[0.07] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3 sticky top-0 z-30 transition-colors">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-slate-200/80 dark:border-white/12 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-2xs"
              aria-label={t.common.openMenu}
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 dark:text-slate-500 font-medium hidden sm:inline whitespace-nowrap shrink-0">SMART SOC</span>
              <span className="text-slate-300 dark:text-slate-600 hidden sm:inline shrink-0">/</span>
              <span className="font-semibold text-[#0B1526] dark:text-white truncate tracking-[-0.01em]">
                {t.routeTitles[route]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <span className="hidden xl:inline text-xs font-medium text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
              {activeUser.name}
            </span>
            <div className="hidden sm:block">
              <ThemeToggle />
            </div>
            <div className="sm:hidden">
              <ThemeToggle compact />
            </div>
            <div className="hidden sm:block">
              <LanguageSwitcher />
            </div>
            <div className="sm:hidden">
              <LanguageSwitcher compact />
            </div>
            <button
              type="button"
              onClick={() => setRoute('/user/create')}
              className="medco-btn-primary inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.common.createSocCta}</span>
            </button>
          </div>
        </header>

        {/* Active Page Viewport */}
        <main className="flex-1 px-4 sm:px-6 lg:px-10 py-6 sm:py-8 max-w-[1360px] w-full mx-auto space-y-5">
          {isDeviceOffline && (
            <div className="rounded-xl bg-amber-50/90 border border-amber-200 px-4 py-3 text-xs text-amber-950 flex items-center gap-2 shadow-2xs">
              <WifiOff className="w-4 h-4 text-amber-700 shrink-0" />
              <span>{t.common.offlineBanner}</span>
            </div>
          )}
          {autoSyncNotice && (
            <div className="rounded-xl bg-emerald-50/90 border border-emerald-200 px-4 py-3 text-xs text-emerald-950 flex items-center justify-between gap-3 shadow-2xs">
              <span>{isSyncingDrafts ? t.common.syncingDrafts : autoSyncNotice}</span>
              <button
                type="button"
                onClick={clearAutoSyncNotice}
                className="text-emerald-800 hover:underline font-semibold shrink-0"
              >
                {t.common.close}
              </button>
            </div>
          )}
          <Suspense
            fallback={
              <div className="medco-surface rounded-2xl p-12 text-center text-xs text-slate-500 animate-pulse">
                Loading SMART SOC module...
              </div>
            }
          >
            {route === '/user/create' && <UserCreatePage />}
            {route === '/user/review' && <UserReviewPage />}
            {route === '/user/history' && <UserHistoryPage />}
            {route === '/admin/review' && <AdminReviewPage />}
            {route === '/admin/reports' && <AdminReportsPage />}
            {route === '/admin/settings' && <AdminSettingsPage />}
            {route === '/dashboard' && <DashboardPage />}
          </Suspense>
        </main>

        {/* Minimal Executive Corporate Footer (Light & Dark Adaptive) */}
        <footer className="mt-10 border-t border-slate-900/[0.06] dark:border-white/[0.07] bg-white/70 dark:bg-[#091220]/75 backdrop-blur-sm px-4 sm:px-6 lg:px-10 py-5 transition-colors">
          <div className="max-w-[1360px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-5">
              <span className="inline-flex items-center gap-2.5 font-semibold text-[#0B1526] dark:text-white">
                <span className="dark:bg-white dark:rounded dark:px-1.5 dark:py-0.5 inline-flex items-center">
                  <img src="/medco-logo.png" alt="MedcoEnergi" className="h-6 dark:h-4 w-auto object-contain" />
                </span>
                <span className="h-3.5 w-px bg-slate-200 dark:bg-white/15" aria-hidden="true" />
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-medium">
                  <Shield className="w-3.5 h-3.5 text-[#005CA9] dark:text-sky-400" />
                  SMART SOC · MM-434
                </span>
              </span>
              <button
                type="button"
                onClick={() => setPolicyModal('privacy')}
                className="text-slate-500 dark:text-slate-400 hover:text-[#005CA9] dark:hover:text-sky-300 transition-colors font-medium"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => setPolicyModal('cookies')}
                className="text-slate-500 dark:text-slate-400 hover:text-[#005CA9] dark:hover:text-sky-300 transition-colors font-medium"
              >
                Cookies Policy
              </button>
            </div>
            <div className="text-slate-500 dark:text-slate-400 font-medium tracking-wide text-center sm:text-right">
              2026 © CHANCHAI AKSORNDET. All Rights Reserved.
            </div>
          </div>
        </footer>
      </div>

      {/* Privacy / Cookies Policy Modal */}
      {policyModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#0D1A2D] rounded-2xl border border-slate-900/[0.06] dark:border-white/10 shadow-[0_24px_60px_-16px_rgba(11,21,38,0.22)] dark:shadow-[0_24px_60px_-16px_rgba(0,0,0,0.75)] p-6 space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {policyModal === 'privacy' ? 'Privacy Policy — Offshore SSHE Data' : 'Cookies Policy — Session & Offline Storage'}
              </h2>
              <button
                type="button"
                onClick={() => setPolicyModal(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                aria-label={t.common.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {policyModal === 'privacy' ? (
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                SMART SOC Card enforces role-based access control (RBAC) and site-scoped privacy. Reporter identities and raw uploaded card photos are stored privately and redacted by default on executive dashboards, and no observation text or secrets are logged to system telemetry.
              </p>
            ) : (
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                This platform uses strictly necessary HttpOnly JWT session cookies for authentication and local browser storage (IndexedDB / localStorage) exclusively for offline SOC draft resilience and UI language preference (TH / EN / JA). No third-party advertising trackers are used.
              </p>
            )}
            <div className="pt-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-white/10">
              <span>2026 © CHANCHAI AKSORNDET. All Rights Reserved.</span>
              <button
                type="button"
                onClick={() => setPolicyModal(null)}
                className="medco-btn-primary px-4 py-1.5 rounded-full text-xs font-semibold"
              >
                {t.common.close}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Real JWT Authentication Modal */}
      {showLoginModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#0D1A2D] rounded-2xl border border-slate-900/[0.06] dark:border-white/10 shadow-[0_24px_60px_-16px_rgba(11,21,38,0.22)] dark:shadow-[0_24px_60px_-16px_rgba(0,0,0,0.75)] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="dark:bg-white dark:rounded-md dark:px-1.5 dark:py-0.5 inline-flex items-center">
                  <img src="/medco-logo.png" alt="MedcoEnergi" className="h-7 dark:h-5 w-auto object-contain" />
                </span>
                <span className="h-4 w-px bg-slate-200 dark:bg-white/15" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-[#0B1526] dark:text-white">{t.loginModal.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowLoginModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                aria-label={t.common.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{t.loginModal.description}</p>
            <form onSubmit={handleLoginSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">{t.loginModal.emailLabel}</label>
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#081221] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-[#005CA9] dark:focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">{t.loginModal.passwordLabel}</label>
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder={t.loginModal.passwordPlaceholder}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#081221] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#005CA9] dark:focus:border-sky-400 focus:outline-none"
                />
              </div>
              {loginError && (
                <div className="rounded-lg bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-400/30 px-3 py-2 text-xs text-red-800 dark:text-red-200">
                  {loginError}
                </div>
              )}
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowLoginModal(false)}
                  className="px-3.5 py-2 rounded-full border border-slate-300 dark:border-white/15 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.06]"
                >
                  {t.loginModal.cancel}
                </button>
                <button
                  type="submit"
                  disabled={loginBusy}
                  className="medco-btn-primary px-5 py-2 rounded-full text-xs font-semibold disabled:opacity-50"
                >
                  {loginBusy ? t.loginModal.submitting : t.loginModal.submit}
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
      <UiLanguageProvider>
        <ThemeProvider>
          <SocProvider>
            <WorkspaceShell />
          </SocProvider>
        </ThemeProvider>
      </UiLanguageProvider>
    </ErrorBoundary>
  );
}
