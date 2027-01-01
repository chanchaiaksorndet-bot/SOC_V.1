import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Database,
  FilePlus2,
  FileText,
  Mail,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import { useUiLanguage } from '../../lib/i18n';
import type { UserRole } from '../../types/soc';

export type ReportActionType = 'create' | 'print' | 'print_and_email' | 'save';

interface ReportActionsMenuProps {
  role: UserRole;
  emailSendingEnabled?: boolean;
  emailConfigured?: boolean;
  disabled?: boolean;
  onSelect: (action: ReportActionType) => void;
}

const MENU_I18N = {
  th: {
    trigger: 'Report Actions',
    createTitle: 'Create daily report',
    createDesc: 'สร้างร่างรายงานประจำวันตามตัวกรองนี้',
    printTitle: 'Print to PDF',
    printDesc: 'เปิดหน้าจัดพิมพ์ A4 / Save as PDF',
    printEmailTitle: 'Print to PDF & send email',
    printEmailDesc: 'ตรวจสอบ ล็อก SHA-256 พิมพ์และส่งอีเมล',
    saveTitle: 'Save to database',
    saveDesc: 'บันทึกชุดรายงานลง PostgreSQL (Audit Trail)',
    safeBadge: 'Safe T06',
    readOnlyHint: 'สิทธิ์ดู/พิมพ์ PDF เท่านั้น',
  },
  en: {
    trigger: 'Report Actions',
    createTitle: 'Create daily report',
    createDesc: 'Draft a daily report from active filters',
    printTitle: 'Print to PDF',
    printDesc: 'Open A4 print layout / Save as PDF',
    printEmailTitle: 'Print to PDF & send email',
    printEmailDesc: 'Review, lock SHA-256, print & email',
    saveTitle: 'Save to database',
    saveDesc: 'Persist report package to PostgreSQL',
    safeBadge: 'Safe T06',
    readOnlyHint: 'Print/view permission only',
  },
  ja: {
    trigger: 'Report Actions',
    createTitle: 'Create daily report',
    createDesc: '現在の条件で日報ドラフトを作成',
    printTitle: 'Print to PDF',
    printDesc: 'A4印刷レイアウト / PDF保存を開く',
    printEmailTitle: 'Print to PDF & send email',
    printEmailDesc: '承認(SHA-256)・印刷・メール配信',
    saveTitle: 'Save to database',
    saveDesc: 'レポートをPostgreSQLに保存',
    safeBadge: 'Safe T06',
    readOnlyHint: '印刷・閲覧権限のみ',
  },
} as const;

export function ReportActionsMenu({
  role,
  emailSendingEnabled = false,
  emailConfigured = false,
  disabled = false,
  onSelect,
}: ReportActionsMenuProps) {
  const { uiLang } = useUiLanguage();
  const L = MENU_I18N[uiLang];
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  // Separation of Duties (T04): Crew & IT Settings cannot access report exports
  if (role === 'crew' || role === 'it_settings') return null;

  const canMutate = role === 'sshe_reviewer' || role === 'sshe_admin';
  const emailLive = emailConfigured && emailSendingEnabled;

  const items: Array<{
    key: ReportActionType;
    title: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
    iconClass: string;
    allowed: boolean;
    badge?: string;
  }> = [
    {
      key: 'create',
      title: L.createTitle,
      desc: canMutate ? L.createDesc : L.readOnlyHint,
      icon: FilePlus2,
      iconClass: 'text-[#005CA9] dark:text-sky-400',
      allowed: canMutate,
    },
    {
      key: 'print',
      title: L.printTitle,
      desc: L.printDesc,
      icon: Printer,
      iconClass: 'text-emerald-600 dark:text-emerald-400',
      allowed: true,
    },
    {
      key: 'print_and_email',
      title: L.printEmailTitle,
      desc: canMutate ? L.printEmailDesc : L.readOnlyHint,
      icon: Mail,
      iconClass: 'text-amber-600 dark:text-amber-400',
      allowed: canMutate,
      badge: emailLive ? undefined : L.safeBadge,
    },
    {
      key: 'save',
      title: L.saveTitle,
      desc: canMutate ? L.saveDesc : L.readOnlyHint,
      icon: Database,
      iconClass: 'text-indigo-600 dark:text-indigo-400',
      allowed: canMutate,
    },
  ];

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-[#005CA9]/25 dark:border-sky-400/30 bg-[#EDF5FC] dark:bg-sky-500/15 hover:bg-[#DCEBFA] dark:hover:bg-sky-500/25 px-3 py-1.5 text-xs font-semibold text-[#005CA9] dark:text-sky-200 shadow-2xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
      >
        <FileText className="w-3.5 h-3.5 shrink-0" />
        <span>{L.trigger}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-1.5 w-72 rounded-xl border border-slate-200 dark:border-white/12 bg-white dark:bg-[#0D1A2D] shadow-[0_14px_34px_-10px_rgba(11,21,38,0.22)] dark:shadow-[0_18px_40px_-10px_rgba(0,0,0,0.8)] p-1.5 z-40"
        >
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                disabled={!item.allowed}
                onClick={() => {
                  if (!item.allowed) return;
                  setOpen(false);
                  onSelect(item.key);
                }}
                className={`w-full flex items-start gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors ${
                  item.allowed
                    ? 'hover:bg-slate-100 dark:hover:bg-white/[0.07] cursor-pointer'
                    : 'opacity-45 cursor-not-allowed'
                }`}
              >
                <span className="mt-0.5 p-1.5 rounded-lg bg-slate-100 dark:bg-white/[0.06] shrink-0">
                  <Icon className={`w-3.5 h-3.5 ${item.iconClass}`} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-1.5">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {item.title}
                    </span>
                    {item.badge && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-400/25 shrink-0">
                        <ShieldCheck className="w-2.5 h-2.5" />
                        {item.badge}
                      </span>
                    )}
                  </span>
                  <span className="block text-[10.5px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                    {item.desc}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
