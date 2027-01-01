import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { RoutePath } from '../types/soc';

export type UiLanguage = 'th' | 'en' | 'ja';

const STORAGE_KEY = 'smart_soc_ui_language';

export interface UiLanguageMeta {
  code: UiLanguage;
  shortLabel: string;
  nativeLabel: string;
  title: string;
}

export const UI_LANGUAGES: UiLanguageMeta[] = [
  { code: 'th', shortLabel: 'TH', nativeLabel: 'ไทย', title: 'ภาษาไทย (Thai)' },
  { code: 'en', shortLabel: 'EN', nativeLabel: 'EN', title: 'English' },
  { code: 'ja', shortLabel: 'JP', nativeLabel: '日本語', title: '日本語 (Japanese)' },
];

export function FlagIcon({ lang, className = 'w-4 h-3' }: { lang: UiLanguage; className?: string }) {
  if (lang === 'th') {
    return (
      <svg
        viewBox="0 0 24 16"
        className={`${className} rounded-[2px] shadow-[0_0_0_0.5px_rgba(15,23,42,0.18)] shrink-0`}
        aria-hidden="true"
      >
        <rect width="24" height="16" fill="#A51931" />
        <rect y="2.67" width="24" height="10.66" fill="#F4F5F8" />
        <rect y="5.33" width="24" height="5.34" fill="#2D2A4A" />
      </svg>
    );
  }
  if (lang === 'ja') {
    return (
      <svg
        viewBox="0 0 24 16"
        className={`${className} rounded-[2px] shadow-[0_0_0_0.5px_rgba(15,23,42,0.18)] shrink-0`}
        aria-hidden="true"
      >
        <rect width="24" height="16" fill="#FFFFFF" />
        <circle cx="12" cy="8" r="4.6" fill="#BC002D" />
      </svg>
    );
  }
  // United Kingdom flag (English)
  return (
    <svg
      viewBox="0 0 24 16"
      className={`${className} rounded-[2px] shadow-[0_0_0_0.5px_rgba(15,23,42,0.18)] shrink-0`}
      aria-hidden="true"
    >
      <rect width="24" height="16" fill="#012169" />
      <path d="M0 0L24 16M24 0L0 16" stroke="#FFFFFF" strokeWidth="3.2" />
      <path d="M0 0L24 16M24 0L0 16" stroke="#C8102E" strokeWidth="1.5" />
      <path d="M12 0V16M0 8H24" stroke="#FFFFFF" strokeWidth="5" />
      <path d="M12 0V16M0 8H24" stroke="#C8102E" strokeWidth="3" />
    </svg>
  );
}

export interface UiDictionary {
  docTitle: string;
  navGroups: {
    exec: string;
    field: string;
    sshe: string;
  };
  navItems: Record<RoutePath, string>;
  routeTitles: Record<RoutePath, string>;
  common: {
    createSocCta: string;
    databaseFiles: string;
    signInJwt: string;
    signOut: string;
    roleSwitcherLabel: string;
    onlineLabel: string;
    offlineSimLabel: string;
    passcodeLabel: string;
    passcodePlaceholder: string;
    offlineBanner: string;
    syncingDrafts: string;
    close: string;
    openMenu: string;
    closeMenu: string;
    languageLabel: string;
  };
  loginModal: {
    title: string;
    description: string;
    emailLabel: string;
    passwordLabel: string;
    passwordPlaceholder: string;
    cancel: string;
    submit: string;
    submitting: string;
    failedDefault: string;
  };
  pages: {
    dashboard: {
      realtimeTitle: string;
      ssheTitle: string;
      aiTitle: string;
      scopeLabel: string;
      privacyNote: string;
      shiftAll: string;
      shiftDay: string;
      shiftNight: string;
      tabRealtime: string;
      tabSshe: string;
      tabAi: string;
      itBlockedTitle: string;
      itBlockedDesc: string;
    };
    userCreate: {
      title: string;
      rigLabel: string;
      authorLabel: string;
      requestIdLabel: string;
      sourceLanguage: string;
      shiftLabel: string;
      shiftDay: string;
      shiftNight: string;
      viewPendingDrafts: string;
      zoneGroupLabel: string;
      subAreaLabel: string;
      inputMethodLabel: string;
      tabPhoto: string;
      tabHandwriting: string;
      tabSmartForm: string;
      uploadHeading: string;
      uploadSub: string;
      cameraBtn: string;
      chooseFileBtn: string;
    };
    userReview: {
      title: string;
      subtitle: string;
      newCardBtn: string;
      emptyTitle: string;
      emptyDesc: string;
      queueHeading: string;
    };
    userHistory: {
      title: string;
      subtitleOwn: string;
      subtitleSite: string;
      subtitleSuffix: string;
      offlineQueueHeading: string;
      offlineQueueNote: string;
      sendToServer: string;
      sending: string;
    };
    adminReview: {
      title: string;
      subtitle: string;
      searchPlaceholder: string;
      tabPending: string;
      tabApproved: string;
      tabReturned: string;
      tabAll: string;
    };
    adminReports: {
      title: string;
      subtitle: string;
      tabReports: string;
      tabSheets: string;
      tabWorker: string;
      openServerHtml: string;
      printPdf: string;
      stagedEmailWarning: string;
      createDraftHeading: string;
      createDraftBtn: string;
      allReportsHeading: string;
    };
    adminSettings: {
      title: string;
      subtitle: string;
      resetDemoBtn: string;
      tabGlossary: string;
      tabLocations: string;
      tabRecipients: string;
      tabAccounts: string;
    };
  };
}

const DICTIONARIES: Record<UiLanguage, UiDictionary> = {
  th: {
    docTitle: 'SMART SOC Card — แพลตฟอร์ม SSHE นอกชายฝั่ง',
    navGroups: {
      exec: 'ภาพรวมและตัวชี้วัด',
      field: 'หน้าพนักงาน (ทั้ง 2 กะ)',
      sshe: 'SSHE และผู้ดูแลระบบ',
    },
    navItems: {
      '/user/create': 'สร้างบัตร SOC',
      '/user/review': 'ยืนยันต้นฉบับ',
      '/user/history': 'ประวัติและร่างรอส่ง',
      '/admin/review': 'ตรวจรับรอง SSHE',
      '/admin/reports': 'รายงานและชีต',
      '/admin/settings': 'ตั้งค่าและคลังศัพท์',
      '/dashboard': 'แดชบอร์ด SSHE & AI',
    },
    routeTitles: {
      '/user/create': 'พนักงาน / สร้างบัตร SOC',
      '/user/review': 'พนักงาน / ยืนยันต้นฉบับ',
      '/user/history': 'พนักงาน / ประวัติและร่างรอส่ง',
      '/admin/review': 'SSHE / ตรวจรับรองบัตร',
      '/admin/reports': 'SSHE / รายงานและ Google Sheets',
      '/admin/settings': 'ผู้ดูแล / ตั้งค่าและคลังศัพท์',
      '/dashboard': 'ภาพรวม / แดชบอร์ด SSHE และ AI KPI',
    },
    common: {
      createSocCta: 'สร้างบัตร SOC',
      databaseFiles: 'ฐานข้อมูล / ไฟล์',
      signInJwt: 'เข้าสู่ระบบ (JWT Auth)',
      signOut: 'ออก',
      roleSwitcherLabel: 'สลับบทบาททดสอบ (RBAC / T04)',
      onlineLabel: 'เครือข่ายปกติ (Online)',
      offlineSimLabel: 'สัญญาณขาด (Offline T03)',
      passcodeLabel: 'รหัสผ่านสิทธิ์ AI (Passcode)',
      passcodePlaceholder: 'กรอกรหัสผ่านทีมทดสอบ',
      offlineBanner:
        'อุปกรณ์ออฟไลน์อยู่ — สามารถสร้างบัตรและบันทึกร่างลง IndexedDB ได้ ระบบจะซิงก์ขึ้นเซิร์ฟเวอร์อัตโนมัติเมื่อสัญญาณกลับมา',
      syncingDrafts: 'กำลังซิงก์ร่างออฟไลน์...',
      close: 'ปิด',
      openMenu: 'เปิดเมนู',
      closeMenu: 'ปิดเมนู',
      languageLabel: 'เลือกภาษาหน้าเว็บ',
    },
    loginModal: {
      title: 'เข้าสู่ระบบบัญชีองค์กร (JWT Auth)',
      description:
        'ระบบตรวจสอบรหัสผ่านด้วย scrypt และออก Session แบบ HttpOnly JWT Cookie เพื่อบังคับสิทธิ์ RBAC และขอบเขตแท่นที่ฝั่งเซิร์ฟเวอร์',
      emailLabel: 'อีเมลบัญชี',
      passwordLabel: 'รหัสผ่าน',
      passwordPlaceholder: 'กรอกรหัสผ่าน',
      cancel: 'ยกเลิก',
      submit: 'เข้าสู่ระบบ',
      submitting: 'กำลังตรวจสอบ...',
      failedDefault: 'เข้าสู่ระบบไม่สำเร็จ',
    },
    pages: {
      dashboard: {
        realtimeTitle: 'SSHE Operations Performance',
        ssheTitle: 'แดชบอร์ดปฏิบัติการ SSHE (SSHE Operations)',
        aiTitle: 'แดชบอร์ดประสิทธิภาพ AI และระบบ (AI & System KPI)',
        scopeLabel: 'ขอบเขต',
        privacyNote: 'ซ่อนชื่อผู้เขียนและภาพต้นฉบับโดยค่าเริ่มต้น (Blueprint หน้า 3)',
        shiftAll: 'ทั้ง 2 กะ',
        shiftDay: 'กะเช้า',
        shiftNight: 'กะดึก',
        tabRealtime: 'Real-time สด',
        tabSshe: 'SSHE Operations',
        tabAi: 'AI & System KPI',
        itBlockedTitle: 'สิทธิ์ผู้ดูแลบัญชีถูกแยกออกจากข้อมูลบัตร SSHE',
        itBlockedDesc:
          'บัญชี IT Access Admin จัดการได้เฉพาะหน้าตั้งค่า กรุณาสลับบทบาทเป็น "ผู้บริหารแท่น (OIM)" หรือ "ผู้ตรวจ SSHE" เพื่อดูแดชบอร์ด',
      },
      userCreate: {
        title: '01. สร้างบัตรสังเกตการณ์ความปลอดภัย (SOC Card)',
        rigLabel: 'แท่น',
        authorLabel: 'ผู้เขียน',
        requestIdLabel: 'รหัสคำขอ',
        sourceLanguage: 'ภาษาต้นฉบับ',
        shiftLabel: 'กะปฏิบัติงาน',
        shiftDay: 'กะเช้า (06–18)',
        shiftNight: 'กะดึก (18–06)',
        viewPendingDrafts: 'ดูร่างที่รอส่ง',
        zoneGroupLabel: 'กลุ่มพื้นที่ (ตามลำดับแท่น)',
        subAreaLabel: 'จุดปฏิบัติงานย่อย (รหัสพื้นที่เดียวทั้ง 3 ภาษา)',
        inputMethodLabel: 'วิธีบันทึกข้อมูล (รับ 1 บัตรต่อรายการ)',
        tabPhoto: 'ภาพถ่าย / ไฟล์',
        tabHandwriting: 'ลายมือบนจอ',
        tabSmartForm: 'Smart Form',
        uploadHeading: 'ถ่ายภาพบัตร SOC หรืออัปโหลดไฟล์ (JPG / PNG / PDF)',
        uploadSub: 'ระบบบีบอัดภาพอัตโนมัติเพื่อประหยัดสัญญาณบนแท่น · เก็บภาพในพื้นที่ส่วนตัว (Private Storage)',
        cameraBtn: 'ถ่ายภาพจากกล้อง',
        chooseFileBtn: 'เลือกไฟล์ / PDF',
      },
      userReview: {
        title: '03. ตรวจสอบและยืนยันต้นฉบับโดยผู้เขียน',
        subtitle: 'ขยายภาพต้นฉบับเทียบกับผลอ่านครั้งแรกจาก AI · ห้ามตีความช่องที่อ่านไม่ได้เป็น "ไม่มีอันตราย"',
        newCardBtn: 'สร้างบัตรใหม่',
        emptyTitle: 'ไม่มีบัตรที่รอยืนยันต้นฉบับหรือถูกส่งกลับในขณะนี้',
        emptyDesc: 'คุณสามารถสร้างบัตรใหม่พร้อมทดสอบอ่านข้อความจากภาพถ่าย/ลายมือด้วย Gemini OCR ได้ทันที',
        queueHeading: 'คิวรอยืนยัน / ส่งกลับ',
      },
      userHistory: {
        title: 'ประวัติบัตรและร่างที่รอส่ง',
        subtitleOwn: 'เฉพาะบัตรของตนเอง',
        subtitleSite: 'แท่น',
        subtitleSuffix: 'บัตรอนุมัติแล้วแก้ไขได้ผ่านการขอเปิดรุ่นใหม่เท่านั้น',
        offlineQueueHeading: 'ร่างออฟไลน์ในอุปกรณ์',
        offlineQueueNote: 'สถานะทั้งหมดในกล่องนี้คือ "ยังไม่ถึงระบบ" — เปิดส่งได้หลังปิดและเปิดเว็บใหม่',
        sendToServer: 'ส่งเข้าระบบ',
        sending: 'กำลังส่ง...',
      },
      adminReview: {
        title: '04–06. โต๊ะตรวจรับรอง SSHE (Side-by-Side Review)',
        subtitle: 'ตรวจคำปฏิเสธ อุปกรณ์ ตัวเลข และยืนยันความเสี่ยงขั้นสุดท้ายก่อนรับรอง',
        searchPlaceholder: 'ค้นหา SOC ID หรือข้อความ...',
        tabPending: 'รอตรวจ',
        tabApproved: 'อนุมัติแล้ว',
        tabReturned: 'ส่งกลับ',
        tabAll: 'ทั้งหมด',
      },
      adminReports: {
        title: '07. รายงาน HTML/PDF, อนุมัติส่งอีเมล และ Google Sheets',
        subtitle: 'Admin ตรวจตัวอย่างฉบับจริง รายชื่อผู้รับ และไฟล์แนบก่อนอนุมัติส่งแต่ละฉบับ · แก้เนื้อหา ไฟล์ หรือผู้รับ = ต้องอนุมัติซ้ำ',
        tabReports: 'อนุมัติส่งรายงาน',
        tabSheets: 'Google Sheets Sync',
        tabWorker: 'คิวงาน Worker & ระบบเชื่อมต่อ',
        openServerHtml: 'เปิด HTML จากเซิร์ฟเวอร์',
        printPdf: 'พิมพ์ / บันทึก PDF',
        stagedEmailWarning:
          'โหมดจำลองการส่งอีเมล (Staged Mode — T06 Safety Guard): ระบบยังไม่ได้เปิดส่งอีเมลจริง กรุณาตั้งค่า RESEND_API_KEY, EMAIL_FROM และ EMAIL_SENDING_ENABLED=true ใน Railway (SOC_V.1 → Variables) เพื่อส่งอีเมลจริง',
        createDraftHeading: 'สร้างชุดรายงานใหม่จากบัตรที่รับรองแล้ว',
        createDraftBtn: 'สร้างร่าง',
        allReportsHeading: 'ชุดรายงานทั้งหมด',
      },
      adminSettings: {
        title: 'ตั้งค่าระบบ คลังศัพท์ SSHE พื้นที่ และสิทธิ์บัญชี',
        subtitle: 'สิทธิ์ดูแลบัญชีไม่ให้สิทธิ์อ่านข้อความบัตรทุกใบโดยอัตโนมัติ · การเพิ่มคลังศัพท์จะมีผลทันทีกับ Gemini AI OCR และ Translation',
        resetDemoBtn: 'รีเซ็ตชุดสาธิต 200 ใบ',
        tabGlossary: 'คลังศัพท์ SSHE',
        tabLocations: 'พื้นที่แท่น',
        tabRecipients: 'ผู้รับรายงาน',
        tabAccounts: 'บัญชีและขอบเขตสิทธิ์',
      },
    },
  },
  en: {
    docTitle: 'SMART SOC Card — Offshore SSHE Platform',
    navGroups: {
      exec: 'Overview & KPIs',
      field: 'Crew Portal (Day & Night)',
      sshe: 'SSHE & Administration',
    },
    navItems: {
      '/user/create': 'Create SOC Card',
      '/user/review': 'Confirm Original',
      '/user/history': 'History & Drafts',
      '/admin/review': 'SSHE Review Queue',
      '/admin/reports': 'Reports & Sheets',
      '/admin/settings': 'Settings & Glossary',
      '/dashboard': 'SSHE & AI Dashboard',
    },
    routeTitles: {
      '/user/create': 'Crew / Create SOC Card',
      '/user/review': 'Crew / Confirm Original Text',
      '/user/history': 'Crew / History & Offline Drafts',
      '/admin/review': 'SSHE / Card Verification Workbench',
      '/admin/reports': 'SSHE / Reports & Google Sheets',
      '/admin/settings': 'Admin / Settings & SSHE Glossary',
      '/dashboard': 'Overview / SSHE & AI KPI Dashboard',
    },
    common: {
      createSocCta: 'New SOC Card',
      databaseFiles: 'Database / Storage',
      signInJwt: 'Sign In (JWT Auth)',
      signOut: 'Sign Out',
      roleSwitcherLabel: 'Switch Test Role (RBAC / T04)',
      onlineLabel: 'Network Online',
      offlineSimLabel: 'Offline Mode (T03)',
      passcodeLabel: 'AI Access Passcode',
      passcodePlaceholder: 'Enter team passcode',
      offlineBanner:
        'Device is offline — you can still create cards and save drafts to IndexedDB. Drafts will auto-sync once connectivity returns.',
      syncingDrafts: 'Syncing offline drafts...',
      close: 'Dismiss',
      openMenu: 'Open navigation',
      closeMenu: 'Close navigation',
      languageLabel: 'Select interface language',
    },
    loginModal: {
      title: 'Enterprise Sign In (JWT Auth)',
      description:
        'Verifies credentials with scrypt and issues an HttpOnly JWT session cookie to enforce server-side RBAC and rig scope.',
      emailLabel: 'Account Email',
      passwordLabel: 'Password',
      passwordPlaceholder: 'Enter password',
      cancel: 'Cancel',
      submit: 'Sign In',
      submitting: 'Verifying...',
      failedDefault: 'Authentication failed',
    },
    pages: {
      dashboard: {
        realtimeTitle: 'SSHE Operations Performance',
        ssheTitle: 'SSHE Operations Dashboard',
        aiTitle: 'AI & System Performance Dashboard',
        scopeLabel: 'Scope',
        privacyNote: 'Reporter identities and raw photos hidden by default (Blueprint Page 3)',
        shiftAll: 'All Shifts',
        shiftDay: 'Day Shift',
        shiftNight: 'Night Shift',
        tabRealtime: 'Real-time Live',
        tabSshe: 'SSHE Operations',
        tabAi: 'AI & System KPI',
        itBlockedTitle: 'IT Access Admin is separated from SSHE card data',
        itBlockedDesc:
          'IT Settings Admin can manage settings only. Switch to OIM Executive or SSHE Reviewer to view operational dashboards.',
      },
      userCreate: {
        title: '01. Create Safety Observation Card (SOC Card)',
        rigLabel: 'Rig',
        authorLabel: 'Author',
        requestIdLabel: 'Request ID',
        sourceLanguage: 'Source Language',
        shiftLabel: 'Work Shift',
        shiftDay: 'Day (06–18)',
        shiftNight: 'Night (18–06)',
        viewPendingDrafts: 'View Pending Drafts',
        zoneGroupLabel: 'Area Zone Group',
        subAreaLabel: 'Work Sub-Area (Unified ID across TH/EN/MS)',
        inputMethodLabel: 'Capture Method (1 Card per Submission)',
        tabPhoto: 'Photo / File',
        tabHandwriting: 'Handwriting',
        tabSmartForm: 'Smart Form',
        uploadHeading: 'Snap SOC Card Photo or Upload File (JPG / PNG / PDF)',
        uploadSub: 'Auto-compressed for offshore bandwidth · Stored securely in Private Storage',
        cameraBtn: 'Take Photo',
        chooseFileBtn: 'Choose File / PDF',
      },
      userReview: {
        title: '03. Author Original Text Verification',
        subtitle: 'Zoom and compare the original image against AI OCR output · Never interpret illegible text as "no hazard".',
        newCardBtn: 'Create New Card',
        emptyTitle: 'No cards awaiting confirmation or returned',
        emptyDesc: 'Create a new card to test photo or handwriting OCR with Gemini AI immediately.',
        queueHeading: 'Pending Confirm / Returned',
      },
      userHistory: {
        title: 'Card History & Offline Draft Queue',
        subtitleOwn: 'Own cards only',
        subtitleSite: 'Site',
        subtitleSuffix: 'Approved cards can only be modified via a new revision reopen request',
        offlineQueueHeading: 'Offline Drafts on Device',
        offlineQueueNote: 'All drafts here are "Not yet on server" — safe across reload and ready to sync when online',
        sendToServer: 'Submit Now',
        sending: 'Submitting...',
      },
      adminReview: {
        title: '04–06. SSHE Verification Workbench (Side-by-Side)',
        subtitle: 'Verify negations, equipment IDs, measurements, and final risk severity before approval',
        searchPlaceholder: 'Search SOC ID or text...',
        tabPending: 'Pending',
        tabApproved: 'Approved',
        tabReturned: 'Returned',
        tabAll: 'All',
      },
      adminReports: {
        title: '07. HTML/PDF Reports, Email Approval Gate & Google Sheets',
        subtitle: 'Admin verifies preview, recipients, and attachments before sending · Any edit invalidates approval hash',
        tabReports: 'Report Approval',
        tabSheets: 'Google Sheets Sync',
        tabWorker: 'Worker Queue & Integrations',
        openServerHtml: 'Open Server HTML',
        printPdf: 'Print / Save PDF',
        stagedEmailWarning:
          'Staged Email Mode (T06 Safety Guard): External email delivery is currently disabled. Configure RESEND_API_KEY, EMAIL_FROM, and EMAIL_SENDING_ENABLED=true in Railway (SOC_V.1 → Variables) to send live emails.',
        createDraftHeading: 'Create New Report Package from Approved Cards',
        createDraftBtn: 'Create Draft',
        allReportsHeading: 'All Report Packages',
      },
      adminSettings: {
        title: 'System Settings, SSHE Glossary, Locations & Accounts',
        subtitle: 'Separation of duties applies · New glossary entries immediately guide Gemini AI OCR & Translation',
        resetDemoBtn: 'Reset 200 Demo Cards',
        tabGlossary: 'SSHE Glossary',
        tabLocations: 'Rig Locations',
        tabRecipients: 'Report Recipients',
        tabAccounts: 'Accounts & RBAC',
      },
    },
  },
  ja: {
    docTitle: 'SMART SOC Card — オフショアSSHE安全観察プラットフォーム',
    navGroups: {
      exec: '概要・KPI分析',
      field: '現場クルー（昼・夜勤）',
      sshe: 'SSHE・システム管理',
    },
    navItems: {
      '/user/create': 'SOCカード作成',
      '/user/review': '原本テキスト確認',
      '/user/history': '履歴・下書き送信',
      '/admin/review': 'SSHE審査・承認',
      '/admin/reports': 'レポート・シート',
      '/admin/settings': '設定・用語集',
      '/dashboard': 'SSHE・AIダッシュボード',
    },
    routeTitles: {
      '/user/create': '現場クルー / SOCカード作成',
      '/user/review': '現場クルー / 原本テキスト確認',
      '/user/history': '現場クルー / 履歴・オフライン下書き',
      '/admin/review': 'SSHE / カード審査ワークベンチ',
      '/admin/reports': 'SSHE / HTMLレポート・Google Sheets',
      '/admin/settings': '管理者 / システム設定・SSHE用語集',
      '/dashboard': '概要 / SSHE・AIパフォーマンスKPI',
    },
    common: {
      createSocCta: 'SOCカード作成',
      databaseFiles: 'DB・ストレージ',
      signInJwt: 'ログイン (JWT認証)',
      signOut: 'ログアウト',
      roleSwitcherLabel: 'テスト権限切替 (RBAC / T04)',
      onlineLabel: 'オンライン接続中',
      offlineSimLabel: 'オフライン検証 (T03)',
      passcodeLabel: 'AIアクセスパスコード',
      passcodePlaceholder: 'パスコードを入力',
      offlineBanner:
        'オフライン状態です — カード作成とIndexedDBへの下書き保存が可能です。通信復帰後に自動同期されます。',
      syncingDrafts: 'オフライン下書きを同期中...',
      close: '閉じる',
      openMenu: 'メニューを開く',
      closeMenu: 'メニューを閉じる',
      languageLabel: '表示言語を選択',
    },
    loginModal: {
      title: '組織アカウントログイン (JWT認証)',
      description:
        'scryptによるパスワード検証後、HttpOnly JWT Cookieを発行し、サーバー側でRBACとリグ権限範囲を強制します。',
      emailLabel: 'メールアドレス',
      passwordLabel: 'パスワード',
      passwordPlaceholder: 'パスワードを入力',
      cancel: 'キャンセル',
      submit: 'ログイン',
      submitting: '認証中...',
      failedDefault: 'ログインに失敗しました',
    },
    pages: {
      dashboard: {
        realtimeTitle: 'SSHE Operations Performance',
        ssheTitle: 'SSHE運用ダッシュボード',
        aiTitle: 'AI・システムパフォーマンスKPI',
        scopeLabel: '対象範囲',
        privacyNote: '作成者氏名と原本写真は初期設定で非表示（Blueprint P.3）',
        shiftAll: '全シフト',
        shiftDay: '日勤',
        shiftNight: '夜勤',
        tabRealtime: 'リアルタイム',
        tabSshe: 'SSHE運用',
        tabAi: 'AI・システムKPI',
        itBlockedTitle: 'IT管理権限はSSHEカードデータから分離されています',
        itBlockedDesc:
          'IT設定管理者は設定画面のみ操作可能です。ダッシュボード閲覧にはOIMまたはSSHE審査担当者へ切り替えてください。',
      },
      userCreate: {
        title: '01. 安全観察カード（SOCカード）作成',
        rigLabel: 'リグ',
        authorLabel: '作成者',
        requestIdLabel: 'リクエストID',
        sourceLanguage: '原本言語',
        shiftLabel: '勤務シフト',
        shiftDay: '日勤 (06–18)',
        shiftNight: '夜勤 (18–06)',
        viewPendingDrafts: '未送信の下書きを見る',
        zoneGroupLabel: 'エリア区分',
        subAreaLabel: '作業サブエリア（3言語共通コード）',
        inputMethodLabel: '記録方法（1件につきカード1枚）',
        tabPhoto: '写真 / ファイル',
        tabHandwriting: '手書き入力',
        tabSmartForm: 'スマート入力',
        uploadHeading: 'SOCカードの撮影またはファイル選択 (JPG / PNG / PDF)',
        uploadSub: '海上通信向けに自動圧縮 · プライベートストレージに安全保存',
        cameraBtn: 'カメラで撮影',
        chooseFileBtn: 'ファイル / PDF選択',
      },
      userReview: {
        title: '03. 作成者による原本テキスト確認',
        subtitle: '原本画像を拡大しAI OCR結果と比較してください · 判読不能な箇所を「異常なし」と解釈しないでください。',
        newCardBtn: '新規カード作成',
        emptyTitle: '確認待ちまたは差戻し中のカードはありません',
        emptyDesc: '新規カードを作成して写真・手書きのGemini AI OCRをすぐに検証できます。',
        queueHeading: '確認待ち・差戻し',
      },
      userHistory: {
        title: 'カード履歴・オフライン下書き',
        subtitleOwn: '自分のカードのみ',
        subtitleSite: 'サイト',
        subtitleSuffix: '承認済みカードは改訂版（リビジョン）申請経由でのみ変更可能です',
        offlineQueueHeading: '端末内のオフライン下書き',
        offlineQueueNote: 'この一覧は「サーバー未送信」状態です — 再起動後も保持され復帰後に送信できます',
        sendToServer: 'サーバーへ送信',
        sending: '送信中...',
      },
      adminReview: {
        title: '04–06. SSHE審査・承認ワークベンチ',
        subtitle: '否定表現・機器番号・数値・最終リスク評価を確認してから承認してください',
        searchPlaceholder: 'SOC IDまたは本文を検索...',
        tabPending: '審査待ち',
        tabApproved: '承認済み',
        tabReturned: '差戻し',
        tabAll: 'すべて',
      },
      adminReports: {
        title: '07. HTML/PDFレポート・送信承認・Google Sheets連携',
        subtitle: '管理者がプレビュー・宛先・添付を確認して承認 · 変更時は承認ハッシュが自動無効化されます',
        tabReports: 'レポート承認',
        tabSheets: 'Google Sheets同期',
        tabWorker: 'ワーカーキュー・外部連携',
        openServerHtml: 'サーバーHTMLを開く',
        printPdf: '印刷 / PDF保存',
        stagedEmailWarning:
          'メール送信テストモード（T06安全ガード稼働中）：外部メール送信は現在無効です。実送信するにはRailway（SOC_V.1 → Variables）でRESEND_API_KEY、EMAIL_FROM、EMAIL_SENDING_ENABLED=trueを設定してください。',
        createDraftHeading: '承認済みカードから新規レポート作成',
        createDraftBtn: '下書き作成',
        allReportsHeading: 'すべてのレポート',
      },
      adminSettings: {
        title: 'システム設定・SSHE用語集・エリア・アカウント管理',
        subtitle: '権限分離を厳守 · 追加した用語はGemini AI OCRおよび翻訳に即時反映されます',
        resetDemoBtn: 'デモデータ200件を初期化',
        tabGlossary: 'SSHE用語集',
        tabLocations: 'リグエリア',
        tabRecipients: 'レポート宛先',
        tabAccounts: 'アカウント・RBAC',
      },
    },
  },
};

interface UiLanguageContextValue {
  uiLang: UiLanguage;
  setUiLang: (lang: UiLanguage) => void;
  t: UiDictionary;
}

const UiLanguageContext = createContext<UiLanguageContextValue | null>(null);

function readInitialLanguage(): UiLanguage {
  if (typeof window === 'undefined') return 'th';
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (saved === 'th' || saved === 'en' || saved === 'ja') return saved;
  return 'th';
}

export function UiLanguageProvider({ children }: { children: React.ReactNode }) {
  const [uiLang, setUiLangState] = useState<UiLanguage>(readInitialLanguage);

  const setUiLang = (lang: UiLanguage) => {
    setUiLangState(lang);
    try {
      window.localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // ignore storage quota error
    }
  };

  useEffect(() => {
    document.documentElement.lang = uiLang;
    document.title = DICTIONARIES[uiLang].docTitle;
  }, [uiLang]);

  const value = useMemo<UiLanguageContextValue>(
    () => ({
      uiLang,
      setUiLang,
      t: DICTIONARIES[uiLang],
    }),
    [uiLang]
  );

  return <UiLanguageContext.Provider value={value}>{children}</UiLanguageContext.Provider>;
}

export function useUiLanguage(): UiLanguageContextValue {
  const ctx = useContext(UiLanguageContext);
  if (!ctx) {
    throw new Error('useUiLanguage must be used within UiLanguageProvider');
  }
  return ctx;
}

export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { uiLang, setUiLang, t } = useUiLanguage();
  return (
    <div
      role="group"
      aria-label={t.common.languageLabel}
      className="inline-flex items-center gap-0.5 p-1 rounded-full bg-slate-900/[0.04] dark:bg-white/[0.05] border border-slate-900/[0.06] dark:border-white/[0.09] shrink-0"
    >
      {UI_LANGUAGES.map((item) => {
        const active = uiLang === item.code;
        return (
          <button
            key={item.code}
            type="button"
            onClick={() => setUiLang(item.code)}
            aria-pressed={active}
            title={item.title}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-all whitespace-nowrap cursor-pointer ${
              active
                ? 'bg-white dark:bg-sky-500/20 text-[#005CA9] dark:text-sky-200 shadow-[0_1px_3px_rgba(11,21,38,0.08)] dark:shadow-none ring-1 ring-slate-900/[0.05] dark:ring-sky-400/35'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-white/[0.06]'
            }`}
          >
            <FlagIcon lang={item.code} className="w-3.5 h-[10px]" />
            {!compact && <span>{item.nativeLabel}</span>}
          </button>
        );
      })}
    </div>
  );
}
