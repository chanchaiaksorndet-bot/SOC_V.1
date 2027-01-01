import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useUiLanguage } from './i18n';

export type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'smart_soc_theme';

interface ThemeContextValue {
  theme: ThemeMode;
  isDark: boolean;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage access errors
  }
  return 'light';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);

  const setTheme = (next: ThemeMode) => {
    setThemeState(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const toggleTheme = () => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  };

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#060D18' : '#005CA9');
    }
  }, [theme]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      isDark: theme === 'dark',
      setTheme,
      toggleTheme,
    }),
    [theme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return ctx;
}

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { isDark, toggleTheme } = useTheme();
  const { uiLang } = useUiLanguage();

  const label =
    uiLang === 'th'
      ? isDark
        ? 'โหมดกลางวัน'
        : 'กะดึก Dark'
      : uiLang === 'ja'
      ? isDark
        ? 'ライト'
        : 'ダーク'
      : isDark
      ? 'Light'
      : 'Dark';

  const title =
    uiLang === 'th'
      ? isDark
        ? 'สลับเป็น Medco Executive Light (โหมดกลางวัน)'
        : 'สลับเป็น Control Room Dark Mode (โหมดกะดึก)'
      : isDark
      ? 'Switch to Medco Executive Light'
      : 'Switch to Control Room Dark Mode';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={title}
      aria-label={title}
      aria-pressed={isDark}
      className={`inline-flex items-center gap-1.5 rounded-full border text-[11px] font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
        compact ? 'p-2' : 'px-2.5 py-1.5'
      } ${
        isDark
          ? 'bg-slate-800/80 border-white/12 text-sky-300 hover:bg-slate-700/80 shadow-[0_1px_2px_rgba(0,0,0,0.4)]'
          : 'bg-slate-900/[0.04] border-slate-900/[0.06] text-slate-600 hover:text-[#005CA9] hover:bg-white shadow-2xs'
      }`}
    >
      {isDark ? (
        <Sun className="w-3.5 h-3.5 text-amber-300 shrink-0" />
      ) : (
        <Moon className="w-3.5 h-3.5 shrink-0" />
      )}
      {!compact && <span>{label}</span>}
    </button>
  );
}
