import React, { Suspense, lazy, useEffect, useState } from 'react';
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
import { LanguageSwitcher, UiLanguageProvider, useUiLanguage } from './lib/i18n';
import type { RoutePath } from './types/soc';
import ErrorBoundary from './components/ErrorBoundary';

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
    <div className="flex flex-col h-full bg-[#0C1D30] text-slate-200">
      {/* Brand Wordmark + MMSVS Logo */}
      <div className="px-4 py-3.5 border-b border-white/10 shrink-0 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="bg-white rounded-md px-2.5 py-1.5 shadow-xs inline-flex items-center max-w-[188px]">
            <img
              src="/mmsvs-logo.png"
              alt="MMSVS — An Uzma Company"
              className="h-6 w-auto object-contain"
            />
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1 text-slate-400 hover:text-white shrink-0"
            aria-label={t.common.closeMenu}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex items-center gap-2 min-w-0 px-0.5">
          <Shield className="w-4 h-4 text-[#D95D18] shrink-0" />
          <span className="font-bold text-sm tracking-tight text-white whitespace-nowrap">SMART SOC</span>
          <span className="text-[10px] font-mono text-amber-300/90 px-1.5 py-0.5 rounded bg-white/8">MM-434</span>
        </div>
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {(
          [
            { key: 'exec', heading: t.navGroups.exec },
            { key: 'field', heading: t.navGroups.field },
            { key: 'sshe', heading: t.navGroups.sshe },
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
                    <span className="truncate">{t.navItems[item.path]}</span>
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
            {t.common.databaseFiles}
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
              className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#D95D18]/20 border border-[#D95D18]/50 text-amber-200 hover:bg-[#D95D18]/30 text-xs font-medium"
            >
              <LogIn className="w-3.5 h-3.5" />
              {t.common.signInJwt}
            </button>
          )
        )}
        {!isAuthenticatedSession && (
          <div>
            <label htmlFor="role-switcher" className="block text-[11px] text-slate-400 mb-1">
              {t.common.roleSwitcherLabel}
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
              {isOfflineSimulated ? t.common.offlineSimLabel : t.common.onlineLabel}
            </span>
          </span>
        </button>

        {passcodeRequired && (
          <div>
            <label htmlFor="ai-passcode" className="flex items-center gap-1 text-[11px] text-amber-300 mb-1">
              <KeyRound className="w-3 h-3" />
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
        {/* Clean SaaS Top Bar: Breadcrumb on left + Flag Language Switcher & Primary CTA on right */}
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50"
              aria-label={t.common.openMenu}
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm font-medium text-slate-800 truncate">
              <span className="text-slate-400 font-normal">SMART SOC / </span>
              <span>{t.routeTitles[route]}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <span className="hidden xl:inline text-xs text-slate-500 truncate max-w-[260px]">
              {activeUser.name}
            </span>
            <div className="hidden sm:block">
              <LanguageSwitcher />
            </div>
            <div className="sm:hidden">
              <LanguageSwitcher compact />
            </div>
            <button
              type="button"
              onClick={() => setRoute('/user/create')}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-lg bg-[#D95D18] text-white text-xs font-semibold hover:bg-[#BF4E10] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.common.createSocCta}</span>
            </button>
          </div>
        </header>

        {/* Active Page Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1320px] w-full mx-auto space-y-4">
          {isDeviceOffline && (
            <div className="rounded-lg bg-amber-50 border border-amber-300 px-4 py-2.5 text-xs text-amber-950 flex items-center gap-2">
              <WifiOff className="w-4 h-4 text-amber-700 shrink-0" />
              <span>{t.common.offlineBanner}</span>
            </div>
          )}
          {autoSyncNotice && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs text-emerald-950 flex items-center justify-between gap-3">
              <span>{isSyncingDrafts ? t.common.syncingDrafts : autoSyncNotice}</span>
              <button
                type="button"
                onClick={clearAutoSyncNotice}
                className="text-emerald-800 hover:underline shrink-0"
              >
                {t.common.close}
              </button>
            </div>
          )}
          <Suspense
            fallback={
              <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-xs text-slate-500 animate-pulse">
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

        {/* Corporate Ownership & Policy Footer */}
        <footer className="bg-[#0C1D30] text-slate-300 px-4 sm:px-6 lg:px-8 py-4 mt-8 border-t border-white/10">
          <div className="max-w-[1320px] mx-auto border-t border-white/15 pt-3.5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-2 font-semibold text-white">
                <span className="bg-white rounded px-1.5 py-0.5 inline-flex items-center">
                  <img src="/mmsvs-logo.png" alt="MMSVS" className="h-3.5 w-auto object-contain" />
                </span>
                <Shield className="w-3.5 h-3.5 text-[#D95D18]" />
                SMART SOC · MM-434
              </span>
              <button
                type="button"
                onClick={() => setPolicyModal('privacy')}
                className="text-slate-300 hover:text-white transition-colors"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => setPolicyModal('cookies')}
                className="text-slate-300 hover:text-white transition-colors"
              >
                Cookies Policy
              </button>
            </div>
            <div className="text-slate-200 font-medium tracking-wide text-center sm:text-right">
              2026 © CHANCHAI AKSORNDET. All Rights Reserved.
            </div>
          </div>
        </footer>
      </div>

      {/* Privacy / Cookies Policy Modal */}
      {policyModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-lg border border-slate-200 shadow-xl p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                {policyModal === 'privacy' ? 'Privacy Policy — Offshore SSHE Data' : 'Cookies Policy — Session & Offline Storage'}
              </h2>
              <button
                type="button"
                onClick={() => setPolicyModal(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
                aria-label={t.common.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {policyModal === 'privacy' ? (
              <p className="text-xs text-slate-600 leading-relaxed">
                SMART SOC Card enforces role-based access control (RBAC) and site-scoped privacy. Reporter identities and raw uploaded card photos are stored privately and redacted by default on executive dashboards, and no observation text or secrets are logged to system telemetry.
              </p>
            ) : (
              <p className="text-xs text-slate-600 leading-relaxed">
                This platform uses strictly necessary HttpOnly JWT session cookies for authentication and local browser storage (IndexedDB / localStorage) exclusively for offline SOC draft resilience and UI language preference (TH / EN / JA). No third-party advertising trackers are used.
              </p>
            )}
            <div className="pt-2 flex items-center justify-between text-[11px] text-slate-500 border-t border-slate-100">
              <span>2026 © CHANCHAI AKSORNDET. All Rights Reserved.</span>
              <button
                type="button"
                onClick={() => setPolicyModal(null)}
                className="px-3 py-1.5 rounded-md bg-[#0F2942] text-white text-xs font-semibold hover:bg-[#163858]"
              >
                {t.common.close}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Real JWT Authentication Modal */}
      {showLoginModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-lg border border-slate-200 shadow-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">{t.loginModal.title}</h2>
              <button
                type="button"
                onClick={() => setShowLoginModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
                aria-label={t.common.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">{t.loginModal.description}</p>
            <form onSubmit={handleLoginSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t.loginModal.emailLabel}</label>
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F2942] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t.loginModal.passwordLabel}</label>
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder={t.loginModal.passwordPlaceholder}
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
                  {t.loginModal.cancel}
                </button>
                <button
                  type="submit"
                  disabled={loginBusy}
                  className="px-4 py-2 rounded-md bg-[#0F2942] text-white text-xs font-semibold hover:bg-[#163858] disabled:opacity-50"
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
        <SocProvider>
          <WorkspaceShell />
        </SocProvider>
      </UiLanguageProvider>
    </ErrorBoundary>
  );
}
