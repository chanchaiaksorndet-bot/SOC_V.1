import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type {
  ActionItem,
  ActionStatus,
  DemoUser,
  GlossaryEntry,
  InputMethod,
  LanguageCode,
  LocationNode,
  RecipientContact,
  ReportCadence,
  ReportPackage,
  RoutePath,
  SOCCard,
  SSHECategory,
  SeverityLevel,
  ShiftCode,
  SystemEventLog,
} from '../types/soc';
import {
  DEMO_USERS,
  INITIAL_ACTIONS,
  INITIAL_EVENTS,
  INITIAL_GLOSSARY,
  INITIAL_LOCATIONS,
  INITIAL_RECIPIENTS,
  buildInitialCards,
  buildInitialReports,
} from '../data/seedData';
import { apiUrl, fetchApiHealth, getApiHeaders, setStoredAuthToken } from '../lib/api';
import { loadOfflineDrafts, saveOfflineDrafts } from '../lib/offlineDb';
import {
  computeOffshoreReportDate,
  computeReportApprovalHash,
  detectNegationTerms,
  generateUUID,
} from '../lib/cer';

export interface OfflineDraft {
  client_id: string;
  site_id: string;
  location_id: string;
  shift: ShiftCode;
  language: LanguageCode;
  input_method: InputMethod;
  observed_at: string;
  created_at: string;
  author_id: string;
  author_name: string;
  raw_text: string;
  immediate_action: string;
  image_data_url?: string;
  file_count: number;
  last_error?: string;
}

interface SubmitResult {
  ok: boolean;
  soc_id?: string;
  idempotent_hit?: boolean;
  saved_offline?: boolean;
  error?: string;
}

interface ReviewPayload {
  soc_id: string;
  expected_revision: number;
  decision: 'approve' | 'return';
  approved_en?: string;
  category?: SSHECategory;
  severity?: SeverityLevel;
  return_reason?: string;
  return_field?: string;
  ai_translation_accurate?: boolean;
  ai_category_accurate?: boolean;
  critical_error_caught?: boolean;
}

interface SocContextValue {
  route: RoutePath;
  setRoute: (r: RoutePath) => void;
  activeUser: DemoUser;
  setActiveUserById: (id: string) => void;
  isOfflineSimulated: boolean;
  setIsOfflineSimulated: (v: boolean) => void;
  isDeviceOffline: boolean;
  isSyncingDrafts: boolean;
  autoSyncNotice: string | null;
  clearAutoSyncNotice: () => void;
  syncAllOfflineDrafts: () => Promise<{ synced: number; failed: number }>;
  isSheetsDownSimulated: boolean;
  setIsSheetsDownSimulated: (v: boolean) => void;
  storageMode: 'postgres' | 'memory';
  storageBackend: 's3' | 'local_private';
  isAuthenticatedSession: boolean;
  loginWithPassword: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logoutSession: () => Promise<void>;
  refreshFromServer: () => Promise<void>;

  cards: SOCCard[];
  drafts: OfflineDraft[];
  actions: ActionItem[];
  reports: ReportPackage[];
  locations: LocationNode[];
  glossary: GlossaryEntry[];
  recipients: RecipientContact[];
  events: SystemEventLog[];

  selectedCardId: string | null;
  setSelectedCardId: (id: string | null) => void;

  // Helpers
  getLocationLabel: (locId: string) => string;
  canAccessCard: (card: SOCCard) => { allowed: boolean; reason?: string };

  // Mutations
  saveOfflineDraft: (draft: Omit<OfflineDraft, 'client_id' | 'created_at'> & { client_id?: string }) => OfflineDraft;
  deleteOfflineDraft: (clientId: string) => void;
  submitCard: (payload: {
    client_id: string;
    location_id: string;
    shift: ShiftCode;
    language: LanguageCode;
    input_method: InputMethod;
    observed_at: string;
    raw_text: string;
    immediate_action: string;
    image_data_url?: string;
    file_count: number;
    runAiOcr?: boolean;
  }) => Promise<SubmitResult>;

  runOcrForCard: (socId: string) => Promise<{ ok: boolean; error?: string }>;
  confirmCard: (params: {
    soc_id: string;
    confirmed_text: string;
    immediate_action: string;
    requestHumanHelp?: boolean;
  }) => Promise<{ ok: boolean; aiError?: string }>;

  simulateConcurrentRevisionBump: (socId: string) => void;
  reviewCard: (payload: ReviewPayload) => { ok: boolean; conflict?: boolean; currentRevision?: number; error?: string };
  requestReopenCard: (socId: string, reason: string) => void;

  addActionItem: (params: { soc_id: string; description: string; owner: string; due_date: string }) => void;
  updateActionStatus: (actionId: string, status: ActionStatus, evidence?: string) => void;

  syncCardToSheets: (socId: string) => { ok: boolean; error?: string };
  retryAllPendingSync: () => { synced: number; failed: number };

  createReportDraft: (cadence: ReportCadence, periodLabel: string, socIds: string[], summaryNote: string, recipientEmails: string[]) => ReportPackage;
  updateReportDraft: (reportId: string, patch: Partial<Pick<ReportPackage, 'recipient_list' | 'summary_note' | 'include_pdf_attachment' | 'included_soc_ids'>>) => void;
  approveReport: (reportId: string) => { ok: boolean; error?: string };
  sendReport: (reportId: string) => { ok: boolean; error?: string };
  cancelReport: (reportId: string) => void;

  addGlossaryEntry: (entry: Omit<GlossaryEntry, 'id'>) => void;
  removeGlossaryEntry: (id: string) => void;
  addLocationNode: (node: Omit<LocationNode, 'id'>) => void;
  addRecipient: (contact: Omit<RecipientContact, 'id'>) => void;
  removeRecipient: (id: string) => void;

  logRbacAttempt: (socId: string) => void;
  resetDemoData: () => void;
}

const SocContext = createContext<SocContextValue | null>(null);

const VALID_ROUTES = new Set<RoutePath>([
  '/user/create',
  '/user/review',
  '/user/history',
  '/admin/review',
  '/admin/reports',
  '/admin/settings',
  '/dashboard',
]);

function readInitialRouteFromUrl(): RoutePath {
  if (typeof window === 'undefined') return '/dashboard';
  const path = window.location.pathname as RoutePath;
  return VALID_ROUTES.has(path) ? path : '/dashboard';
}

export function SocProvider({ children }: { children: React.ReactNode }) {
  const [route, setRouteState] = useState<RoutePath>(readInitialRouteFromUrl);

  const setRoute = (nextRoute: RoutePath) => {
    setRouteState(nextRoute);
    if (typeof window !== 'undefined' && window.location.pathname !== nextRoute) {
      try {
        window.history.pushState({ route: nextRoute }, '', nextRoute);
      } catch {
        // Ignore history pushState restrictions in sandboxed iframes
      }
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      setRouteState(readInitialRouteFromUrl());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  const [activeUser, setActiveUser] = useState<DemoUser>(DEMO_USERS[1]); // Default to SSHE Officer for instant rich view
  const [isOfflineSimulated, setIsOfflineSimulated] = useState(false);
  const [isDeviceOffline, setIsDeviceOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [isSyncingDrafts, setIsSyncingDrafts] = useState(false);
  const [autoSyncNotice, setAutoSyncNotice] = useState<string | null>(null);
  const [isSheetsDownSimulated, setIsSheetsDownSimulated] = useState(false);
  const [storageMode, setStorageMode] = useState<'postgres' | 'memory'>('memory');
  const [storageBackend, setStorageBackend] = useState<'s3' | 'local_private'>('local_private');
  const [isAuthenticatedSession, setIsAuthenticatedSession] = useState(false);

  const [cards, setCards] = useState<SOCCard[]>(() => buildInitialCards());
  const [drafts, setDrafts] = useState<OfflineDraft[]>([]);
  const [draftsHydrated, setDraftsHydrated] = useState(false);
  const [actions, setActions] = useState<ActionItem[]>(() => INITIAL_ACTIONS);
  const [reports, setReports] = useState<ReportPackage[]>(() => buildInitialReports());
  const [locations, setLocations] = useState<LocationNode[]>(() => INITIAL_LOCATIONS);
  const [glossary, setGlossary] = useState<GlossaryEntry[]>(() => INITIAL_GLOSSARY);
  const [recipients, setRecipients] = useState<RecipientContact[]>(() => INITIAL_RECIPIENTS);
  const [events, setEvents] = useState<SystemEventLog[]>(() => INITIAL_EVENTS);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);

  const actorHeaders = useMemo(
    () => getApiHeaders({ id: activeUser.id, name: activeUser.name, role: activeUser.role, siteId: activeUser.siteId }),
    [activeUser.id, activeUser.name, activeUser.role, activeUser.siteId]
  );

  const syncServerMutation = (path: string, init: { method: string; body?: unknown }) => {
    if (storageMode !== 'postgres') return;
    void fetch(apiUrl(path), {
      method: init.method,
      headers: actorHeaders,
      credentials: 'include',
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    })
      .then(async (res) => {
        if (!res.ok) {
          let errMsg = `เซิร์ฟเวอร์ปฏิเสธคำขอ (HTTP ${res.status})`;
          try {
            const errJson = (await res.json()) as { error?: string };
            if (errJson?.error) errMsg = errJson.error;
          } catch {
            // Non-JSON error body
          }
          setAutoSyncNotice(`แจ้งเตือนจากเซิร์ฟเวอร์: ${errMsg}`);
        }
      })
      .catch(() => {
        setAutoSyncNotice('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อบันทึกข้อมูลได้ กำลังซิงก์สถานะล่าสุดใหม่');
      })
      .finally(() => {
        void refreshFromServer();
      });
  };

  const refreshFromServer = async () => {
    const health = await fetchApiHealth();
    if (health?.storage?.backend) {
      setStorageBackend(health.storage.backend);
    }
    if (!health?.database?.connected) {
      setStorageMode('memory');
      return;
    }
    try {
      // Check existing HttpOnly cookie / JWT session first
      const meRes = await fetch(apiUrl('/api/auth/me'), {
        headers: getApiHeaders(),
        credentials: 'include',
      });
      let effectiveHeaders = actorHeaders;
      if (meRes.ok) {
        const meData = await meRes.json();
        if (meData.authenticated && meData.user) {
          setIsAuthenticatedSession(true);
          setActiveUser(meData.user as DemoUser);
          effectiveHeaders = getApiHeaders({
            id: meData.user.id,
            name: meData.user.name,
            role: meData.user.role,
            siteId: meData.user.siteId,
          });
        }
      }

      const res = await fetch(apiUrl('/api/bootstrap'), {
        headers: effectiveHeaders,
        credentials: 'include',
      });
      if (!res.ok) return;
      const data = await res.json();
      setStorageMode('postgres');
      if (Array.isArray(data.cards)) setCards(data.cards);
      if (Array.isArray(data.actions)) setActions(data.actions);
      if (Array.isArray(data.reports)) setReports(data.reports);
      if (Array.isArray(data.locations) && data.locations.length > 0) setLocations(data.locations);
      if (Array.isArray(data.glossary) && data.glossary.length > 0) setGlossary(data.glossary);
      if (Array.isArray(data.recipients)) setRecipients(data.recipients);
      if (Array.isArray(data.events)) setEvents(data.events);
    } catch {
      // Keep local state if network hiccups
    }
  };

  const loginWithPassword: SocContextValue['loginWithPassword'] = async (email, password) => {
    try {
      const res = await fetch(apiUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok || !data.user) {
        return { ok: false, error: data.error || 'เข้าสู่ระบบไม่สำเร็จ' };
      }
      if (data.token) setStoredAuthToken(data.token);
      setIsAuthenticatedSession(true);
      setActiveUser(data.user as DemoUser);
      await refreshFromServer();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้' };
    }
  };

  const logoutSession: SocContextValue['logoutSession'] = async () => {
    try {
      await fetch(apiUrl('/api/auth/logout'), {
        method: 'POST',
        credentials: 'include',
      });
    } catch {
      // ignore network error on logout
    }
    setStoredAuthToken('');
    setIsAuthenticatedSession(false);
    setActiveUser(DEMO_USERS[1]);
  };

  useEffect(() => {
    void refreshFromServer();
  }, [activeUser.id]);

  useEffect(() => {
    let active = true;
    loadOfflineDrafts().then((loaded) => {
      if (active) {
        setDrafts(loaded);
        setDraftsHydrated(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!draftsHydrated) return;
    void saveOfflineDrafts(drafts);
  }, [drafts, draftsHydrated]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsDeviceOffline(false);
    const handleOffline = () => setIsDeviceOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const appendEvent = (ev: Omit<SystemEventLog, 'event_id' | 'event_time'>) => {
    setEvents((prev) => [
      {
        ...ev,
        event_id: `EV-${String(prev.length + 1).padStart(3, '0')}`,
        event_time: new Date().toISOString(),
      },
      ...prev,
    ]);
  };

  const setActiveUserById = (id: string) => {
    const found = DEMO_USERS.find((u) => u.id === id);
    if (found) setActiveUser(found);
  };

  const getLocationLabel = (locId: string) => {
    const loc = locations.find((l) => l.id === locId);
    if (!loc) return locId;
    return `${loc.zoneGroup} / ${loc.subAreaTh}`;
  };

  const canAccessCard = (card: SOCCard): { allowed: boolean; reason?: string } => {
    // Blueprint Page 3: IT Account Admin cannot automatically read SOC card text
    if (activeUser.role === 'it_settings') {
      return {
        allowed: false,
        reason: 'สิทธิ์ผู้ดูแลบัญชี (Settings) ไม่ได้รับอนุญาตให้อ่านเนื้อหาบัตร SOC โดยอัตโนมัติ (Separation of Duties)',
      };
    }
    // Site scope check (T04)
    if (activeUser.siteId !== 'ALL' && card.site_id !== activeUser.siteId) {
      return {
        allowed: false,
        reason: `403 Forbidden: บัญชีของคุณมีขอบเขตเฉพาะ ${activeUser.siteId} ไม่สามารถเข้าถึงบัตรของ ${card.site_id} ได้`,
      };
    }
    // Crew can only view their own cards (T04)
    if (activeUser.role === 'crew' && card.author_id !== activeUser.id) {
      return {
        allowed: false,
        reason: '403 Forbidden: พนักงานหน้างานสามารถเปิดดูเฉพาะบัตรของตนเองเท่านั้น',
      };
    }
    return { allowed: true };
  };

  const saveOfflineDraft: SocContextValue['saveOfflineDraft'] = (input) => {
    const draft: OfflineDraft = {
      ...input,
      client_id: input.client_id || generateUUID(),
      created_at: new Date().toISOString(),
    };
    setDrafts((prev) => {
      const exists = prev.some((d) => d.client_id === draft.client_id);
      if (exists) return prev.map((d) => (d.client_id === draft.client_id ? draft : d));
      return [draft, ...prev];
    });
    return draft;
  };

  const deleteOfflineDraft = (clientId: string) => {
    setDrafts((prev) => prev.filter((d) => d.client_id !== clientId));
  };

  const submitCard: SocContextValue['submitCard'] = async (payload) => {
    const siteId = activeUser.siteId === 'ALL' ? 'MM-434' : activeUser.siteId;

    // Offline guard (Blueprint Page 6 & T03 — real browser offline OR simulated offline)
    if (isOfflineSimulated || isDeviceOffline) {
      saveOfflineDraft({
        client_id: payload.client_id,
        site_id: siteId,
        location_id: payload.location_id,
        shift: payload.shift,
        language: payload.language,
        input_method: payload.input_method,
        observed_at: payload.observed_at,
        author_id: activeUser.id,
        author_name: activeUser.name,
        raw_text: payload.raw_text,
        immediate_action: payload.immediate_action,
        image_data_url: payload.image_data_url,
        file_count: payload.file_count,
        last_error: 'เครือข่ายขาดการเชื่อมต่อ — เก็บร่างไว้ในอุปกรณ์แล้ว (ยังไม่ถึงระบบ)',
      });
      return { ok: false, saved_offline: true, error: 'สัญญาณขาด: บันทึกร่างลงอุปกรณ์เรียบร้อย (ยังไม่ถึงระบบ)' };
    }

    // Idempotency check by client_id (Blueprint Page 4 & T03)
    const existing = cards.find((c) => c.client_id === payload.client_id);
    if (existing) {
      appendEvent({
        actor: activeUser.id,
        event_type: 'idempotent_hit',
        soc_id: existing.soc_id,
        duration_ms: 42,
        cost_thb: 0,
      });
      deleteOfflineDraft(payload.client_id);
      return { ok: true, soc_id: existing.soc_id, idempotent_hit: true };
    }

    const nowIso = new Date().toISOString();
    const reportDate = computeOffshoreReportDate(payload.observed_at || nowIso, payload.shift);
    const yymm = reportDate.slice(2, 4) + reportDate.slice(5, 7);
    const maxSeq = cards.reduce((max, c) => {
      const m = c.soc_id.match(/-(\d+)$/);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0);
    const socId = `SOC-${yymm}-${String(maxSeq + 1).padStart(4, '0')}`;

    let rawText = payload.raw_text.trim();
    let immediateAction = payload.immediate_action.trim();
    let illegibleFlag = false;
    let blurWarning = false;
    let modelVersion: string | undefined;
    let ocrErrorNote: string | undefined;

    // Run real server-side Gemini Multimodal OCR when photo/handwriting/pdf image is attached
    if (payload.runAiOcr && payload.image_data_url && payload.input_method !== 'smart_form') {
      const t0 = Date.now();
      try {
        const res = await fetch(apiUrl('/api/ai/ocr'), {
          method: 'POST',
          headers: getApiHeaders(),
          credentials: 'include',
          body: JSON.stringify({
            imageDataUrl: payload.image_data_url,
            language: payload.language,
            glossary,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          ocrErrorNote = data.error || 'AI OCR ล้มเหลว — คงต้นฉบับไว้ให้ผู้เขียนกรอกหรือส่งคนช่วยอ่าน';
          appendEvent({
            actor: 'system/ai',
            event_type: 'ocr_run',
            soc_id: socId,
            duration_ms: Date.now() - t0,
            cost_thb: 0,
            error_code: `HTTP_${res.status}`,
          });
        } else {
          rawText = data.raw_text || rawText;
          if (!immediateAction && data.immediate_action_detected) {
            immediateAction = data.immediate_action_detected;
          }
          illegibleFlag = Boolean(data.illegible_flag);
          blurWarning = Boolean(data.blur_warning);
          modelVersion = data.model_version;
          appendEvent({
            actor: 'system/ai',
            event_type: 'ocr_run',
            soc_id: socId,
            duration_ms: data.duration_ms || Date.now() - t0,
            cost_thb: data.cost_thb || 0.22,
          });
        }
      } catch (err) {
        ocrErrorNote = err instanceof Error ? err.message : 'เชื่อมต่อ AI OCR ไม่สำเร็จ';
      }
    }

    // If connected to PostgreSQL backend, upload photo to Private Object Storage first, then persist via POST /api/cards
    if (storageMode === 'postgres') {
      try {
        let uploadedFileId: string | undefined;
        let signedPreviewUrl: string | undefined = payload.image_data_url;

        if (payload.image_data_url) {
          const uploadRes = await fetch(apiUrl('/api/files/upload'), {
            method: 'POST',
            headers: actorHeaders,
            credentials: 'include',
            body: JSON.stringify({ data_url: payload.image_data_url }),
          });
          if (uploadRes.ok) {
            const uploadData = await uploadRes.json();
            uploadedFileId = uploadData.file_id;
            if (uploadData.signed_url) {
              signedPreviewUrl = uploadData.signed_url.startsWith('http')
                ? uploadData.signed_url
                : apiUrl(uploadData.signed_url);
            }
          }
        }

        const apiRes = await fetch(apiUrl('/api/cards'), {
          method: 'POST',
          headers: actorHeaders,
          credentials: 'include',
          body: JSON.stringify({
            client_id: payload.client_id,
            location_id: payload.location_id,
            shift: payload.shift,
            language: payload.language,
            input_method: payload.input_method,
            observed_at: payload.observed_at || nowIso,
            raw_text: rawText,
            immediate_action: immediateAction,
            file_id: uploadedFileId,
            file_count: payload.file_count,
            model_version: modelVersion,
            illegible_flag: illegibleFlag,
            blur_warning: blurWarning,
          }),
        });
        const apiData = await apiRes.json();
        if (apiRes.ok && apiData.card) {
          const savedCard: SOCCard = {
            ...apiData.card,
            image_data_url: signedPreviewUrl,
          };
          setCards((prev) => {
            const exists = prev.some((c) => c.soc_id === savedCard.soc_id);
            return exists ? prev.map((c) => (c.soc_id === savedCard.soc_id ? savedCard : c)) : [savedCard, ...prev];
          });
          deleteOfflineDraft(payload.client_id);
          setSelectedCardId(savedCard.soc_id);
          return {
            ok: true,
            soc_id: savedCard.soc_id,
            idempotent_hit: Boolean(apiData.idempotent_hit),
            error: ocrErrorNote,
          };
        }
      } catch {
        // Fallback to local state if API unreachable
      }
    }

    const newCard: SOCCard = {
      soc_id: socId,
      client_id: payload.client_id,
      site_id: siteId,
      location_id: payload.location_id,
      shift: payload.shift,
      report_date: reportDate,
      observed_at: payload.observed_at || nowIso,
      submitted_at: nowIso,
      author_id: activeUser.id,
      author_name: activeUser.name,
      language: payload.language,
      input_method: payload.input_method,
      status: '03_pending_confirm',
      file_id: payload.image_data_url ? `FILE-${socId}` : undefined,
      image_data_url: payload.image_data_url,
      file_count: payload.file_count,
      raw_text: rawText,
      confirmed_text: rawText,
      immediate_action: immediateAction,
      model_version: modelVersion,
      illegible_flag: illegibleFlag,
      blur_warning: blurWarning,
      translation_draft: '',
      approved_en: '',
      revision: 1,
      negation_alert: detectNegationTerms(rawText),
      sync_status: 'not_queued',
      sync_attempts: 0,
      history: [
        {
          revision: 1,
          actor: activeUser.name,
          action: 'created',
          timestamp: nowIso,
          note: ocrErrorNote
            ? `รับบัตรแล้ว (${ocrErrorNote})`
            : `รับบัตรแล้ว (${payload.input_method}) ออกรหัส ${socId}`,
        },
      ],
    };

    setCards((prev) => [newCard, ...prev]);
    deleteOfflineDraft(payload.client_id);
    setSelectedCardId(socId);
    appendEvent({
      actor: activeUser.id,
      event_type: 'card_submit',
      soc_id: socId,
      duration_ms: 185,
      cost_thb: 0,
    });

    return { ok: true, soc_id: socId, error: ocrErrorNote };
  };

  const runOcrForCard: SocContextValue['runOcrForCard'] = async (socId) => {
    const card = cards.find((c) => c.soc_id === socId);
    if (!card || !card.image_data_url) {
      return { ok: false, error: 'บัตรนี้ไม่มีไฟล์ภาพต้นฉบับสำหรับอ่านข้อความ' };
    }
    const t0 = Date.now();
    try {
      const res = await fetch(apiUrl('/api/ai/ocr'), {
        method: 'POST',
        headers: getApiHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          imageDataUrl: card.image_data_url,
          language: card.language,
          glossary,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        appendEvent({
          actor: 'system/ai',
          event_type: 'ocr_run',
          soc_id: socId,
          duration_ms: Date.now() - t0,
          cost_thb: 0,
          error_code: `HTTP_${res.status}`,
        });
        return { ok: false, error: data.error || 'AI OCR ขัดข้อง' };
      }
      setCards((prev) =>
        prev.map((c) =>
          c.soc_id === socId
            ? {
                ...c,
                raw_text: data.raw_text || c.raw_text,
                confirmed_text: data.raw_text || c.confirmed_text,
                immediate_action: c.immediate_action || data.immediate_action_detected || '',
                illegible_flag: Boolean(data.illegible_flag),
                blur_warning: Boolean(data.blur_warning),
                model_version: data.model_version,
                negation_alert: detectNegationTerms(data.raw_text || c.raw_text),
              }
            : c
        )
      );
      appendEvent({
        actor: 'system/ai',
        event_type: 'ocr_run',
        soc_id: socId,
        duration_ms: data.duration_ms || Date.now() - t0,
        cost_thb: data.cost_thb || 0.22,
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'เชื่อมต่อ AI OCR ไม่สำเร็จ' };
    }
  };

  const confirmCard: SocContextValue['confirmCard'] = async ({
    soc_id,
    confirmed_text,
    immediate_action,
    requestHumanHelp,
  }) => {
    const card = cards.find((c) => c.soc_id === soc_id);
    if (!card) return { ok: false, aiError: 'ไม่พบบัตร SOC ที่ต้องการยืนยัน' };

    const nowIso = new Date().toISOString();

    if (requestHumanHelp) {
      syncServerMutation(`/api/cards/${encodeURIComponent(soc_id)}/confirm`, {
        method: 'POST',
        body: {
          confirmed_text,
          immediate_action,
          request_human_help: true,
        },
      });
      setCards((prev) =>
        prev.map((c) =>
          c.soc_id === soc_id
            ? {
                ...c,
                confirmed_text,
                immediate_action,
                needs_human_transcribe: true,
                status: '04_pending_review',
                history: [
                  ...c.history,
                  {
                    revision: c.revision,
                    actor: activeUser.name,
                    action: 'confirmed',
                    timestamp: nowIso,
                    note: 'ส่งคิวคนช่วยอ่าน (ไม่เดาคำที่อ่านไม่ออก)',
                  },
                ],
              }
            : c
        )
      );
      appendEvent({ actor: activeUser.id, event_type: 'card_confirm', soc_id, duration_ms: 90, cost_thb: 0 });
      return { ok: true };
    }

    // Call real server-side Gemini SSHE Translation
    let translationDraft = card.translation_draft;
    let immediateActionEn = card.immediate_action_en;
    let suggestedCategory = card.suggested_category;
    let suggestedSeverity = card.suggested_severity;
    let negationTerms = detectNegationTerms(confirmed_text);
    let aiError: string | undefined;

    const t0 = Date.now();
    try {
      const res = await fetch(apiUrl('/api/ai/translate'), {
        method: 'POST',
        headers: getApiHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          confirmed_text,
          immediate_action,
          language: card.language,
          glossary,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        aiError = data.error || 'AI แปลภาษาไม่สำเร็จ — ส่งเข้าคิว SSHE เพื่อแปลและตรวจด้วยคน';
        appendEvent({
          actor: 'system/ai',
          event_type: 'translate_run',
          soc_id,
          duration_ms: Date.now() - t0,
          cost_thb: 0,
          error_code: `HTTP_${res.status}`,
        });
      } else {
        translationDraft = data.translation_draft || '';
        immediateActionEn = data.immediate_action_en || '';
        suggestedCategory = data.suggested_category as SSHECategory;
        suggestedSeverity = data.suggested_severity as SeverityLevel;
        if (Array.isArray(data.negation_terms_found) && data.negation_terms_found.length > 0) {
          negationTerms = Array.from(new Set([...negationTerms, ...data.negation_terms_found]));
        }
        appendEvent({
          actor: 'system/ai',
          event_type: 'translate_run',
          soc_id,
          duration_ms: data.duration_ms || Date.now() - t0,
          cost_thb: data.cost_thb || 0.14,
        });
      }
    } catch (err) {
      aiError = err instanceof Error ? err.message : 'เชื่อมต่อบริการแปลภาษาไม่สำเร็จ';
    }

    syncServerMutation(`/api/cards/${encodeURIComponent(soc_id)}/confirm`, {
      method: 'POST',
      body: {
        confirmed_text,
        immediate_action,
        request_human_help: false,
        translation_draft: translationDraft,
        immediate_action_en: immediateActionEn,
        suggested_category: suggestedCategory,
        suggested_severity: suggestedSeverity,
      },
    });

    setCards((prev) =>
      prev.map((c) =>
        c.soc_id === soc_id
          ? {
              ...c,
              confirmed_text,
              immediate_action,
              needs_human_transcribe: false,
              status: '04_pending_review',
              translation_draft: translationDraft,
              immediate_action_en: immediateActionEn,
              suggested_category: suggestedCategory,
              suggested_severity: suggestedSeverity,
              negation_alert: negationTerms,
              return_reason: undefined,
              return_field: undefined,
              history: [
                ...c.history,
                {
                  revision: c.revision,
                  actor: activeUser.name,
                  action: 'confirmed',
                  timestamp: nowIso,
                  note: aiError ? `ยืนยันต้นฉบับแล้ว (AI ขัดข้อง: ${aiError})` : 'ยืนยันต้นฉบับและสร้างฉบับแปลด้วย AI แล้ว',
                },
              ],
            }
          : c
      )
    );
    appendEvent({ actor: activeUser.id, event_type: 'card_confirm', soc_id, duration_ms: 120, cost_thb: 0 });
    return { ok: true, aiError };
  };

  const simulateConcurrentRevisionBump = (socId: string) => {
    const nowIso = new Date().toISOString();
    setCards((prev) =>
      prev.map((c) =>
        c.soc_id === socId
          ? {
              ...c,
              revision: c.revision + 1,
              history: [
                ...c.history,
                {
                  revision: c.revision + 1,
                  actor: 'SSHE Reviewer #2 (Simulated)',
                  action: 'conflict_rejected',
                  timestamp: nowIso,
                  note: `จำลองผู้ตรวจคนที่สองอัปเดตข้อมูลเป็นรุ่น r${c.revision + 1}`,
                },
              ],
            }
          : c
      )
    );
  };

  const reviewCard: SocContextValue['reviewCard'] = (payload) => {
    const card = cards.find((c) => c.soc_id === payload.soc_id);
    if (!card) return { ok: false, error: 'ไม่พบบัตร SOC' };

    // Blueprint Page 4: Optimistic Locking revision check
    if (card.revision !== payload.expected_revision) {
      appendEvent({
        actor: activeUser.id,
        event_type: 'conflict_409',
        soc_id: card.soc_id,
        duration_ms: 55,
        cost_thb: 0,
        error_code: '409_REVISION_CONFLICT',
      });
      return {
        ok: false,
        conflict: true,
        currentRevision: card.revision,
        error: `409 Conflict: บัตรนี้ถูกแก้ไขเป็นรุ่น r${card.revision} แล้ว (หน้าจอของคุณกำลังเปิดรุ่น r${payload.expected_revision}) กรุณาโหลดข้อมูลล่าสุดก่อนตรวจใหม่`,
      };
    }

    const nowIso = new Date().toISOString();
    const nextRev = card.revision + 1;

    syncServerMutation(`/api/cards/${encodeURIComponent(card.soc_id)}/review`, {
      method: 'POST',
      body: payload,
    });

    if (payload.decision === 'return') {
      if (!payload.return_reason?.trim()) {
        return { ok: false, error: 'กรุณาระบุเหตุผลที่ส่งกลับแก้ไข (Blueprint Page 2–3)' };
      }
      setCards((prev) =>
        prev.map((c) =>
          c.soc_id === card.soc_id
            ? {
                ...c,
                status: '05_returned',
                revision: nextRev,
                return_reason: payload.return_reason?.trim(),
                return_field: payload.return_field || 'รายละเอียดข้อสังเกต',
                reviewer_id: activeUser.id,
                reviewer_name: activeUser.name,
                reviewed_at: nowIso,
                critical_error_caught: payload.critical_error_caught ?? c.critical_error_caught,
                ai_translation_accurate: payload.ai_translation_accurate ?? c.ai_translation_accurate,
                history: [
                  ...c.history,
                  {
                    revision: nextRev,
                    actor: activeUser.name,
                    action: 'returned',
                    timestamp: nowIso,
                    note: `ส่งกลับแก้ไข [${payload.return_field || 'ทั่วไป'}]: ${payload.return_reason}`,
                  },
                ],
              }
            : c
        )
      );
      appendEvent({ actor: activeUser.id, event_type: 'card_return', soc_id: card.soc_id, duration_ms: 140, cost_thb: 0 });
      return { ok: true };
    }

    // Approve card (06_approved) + queue Sheets sync
    const sheetsOk = !isSheetsDownSimulated;
    setCards((prev) =>
      prev.map((c) =>
        c.soc_id === card.soc_id
          ? {
              ...c,
              status: '06_approved',
              revision: nextRev,
              approved_en: payload.approved_en?.trim() || c.translation_draft,
              category: payload.category || c.suggested_category || 'Equipment Integrity',
              severity: payload.severity || c.suggested_severity || 'Medium',
              reviewer_id: activeUser.id,
              reviewer_name: activeUser.name,
              reviewed_at: nowIso,
              ai_translation_accurate: payload.ai_translation_accurate ?? true,
              ai_category_accurate: payload.ai_category_accurate ?? (payload.category === c.suggested_category),
              critical_error_caught: payload.critical_error_caught ?? c.critical_error_caught,
              sync_status: sheetsOk ? 'synced' : 'failed',
              synced_at: sheetsOk ? nowIso : undefined,
              sync_attempts: c.sync_attempts + 1,
              sync_error: sheetsOk ? undefined : 'Google Sheets API ปลายทางขัดข้อง — เก็บไว้ในฐานหลักแล้วรอซิงก์ซ้ำ',
              history: [
                ...c.history,
                {
                  revision: nextRev,
                  actor: activeUser.name,
                  action: 'approved',
                  timestamp: nowIso,
                  note: sheetsOk
                    ? `รับรองรุ่น r${nextRev} (${payload.category} / ${payload.severity}) และซิงก์ Google Sheets แล้ว`
                    : `รับรองรุ่น r${nextRev} แล้ว (ชีตปลายทางล่ม — ค้างในคิวซิงก์)`,
                },
              ],
            }
          : c
      )
    );

    appendEvent({ actor: activeUser.id, event_type: 'card_approve', soc_id: card.soc_id, duration_ms: 220, cost_thb: 0 });
    appendEvent({
      actor: 'system/worker',
      event_type: 'sheets_sync',
      soc_id: card.soc_id,
      duration_ms: sheetsOk ? 640 : 1800,
      cost_thb: sheetsOk ? 0.02 : 0,
      error_code: sheetsOk ? undefined : 'SHEETS_503_RETRY_QUEUED',
    });

    return { ok: true };
  };

  const requestReopenCard = (socId: string, reason: string) => {
    syncServerMutation(`/api/cards/${encodeURIComponent(socId)}/reopen`, {
      method: 'POST',
      body: { reason },
    });
    const nowIso = new Date().toISOString();
    setCards((prev) =>
      prev.map((c) =>
        c.soc_id === socId
          ? {
              ...c,
              status: '04_pending_review',
              revision: c.revision + 1,
              history: [
                ...c.history,
                {
                  revision: c.revision + 1,
                  actor: activeUser.name,
                  action: 'reopened',
                  timestamp: nowIso,
                  note: `ขอเปิดรุ่นใหม่ r${c.revision + 1}: ${reason}`,
                },
              ],
            }
          : c
      )
    );
  };

  const addActionItem: SocContextValue['addActionItem'] = ({ soc_id, description, owner, due_date }) => {
    syncServerMutation(`/api/cards/${encodeURIComponent(soc_id)}/actions`, {
      method: 'POST',
      body: { description, owner, due_date },
    });
    const nextNum = actions.length + 1;
    const item: ActionItem = {
      action_id: `ACT-2612-${String(nextNum).padStart(3, '0')}`,
      soc_id,
      description: description.trim(),
      owner: owner.trim(),
      due_date,
      status: 'Open',
    };
    setActions((prev) => [item, ...prev]);
  };

  const updateActionStatus: SocContextValue['updateActionStatus'] = (actionId, status, evidence) => {
    syncServerMutation(`/api/actions/${encodeURIComponent(actionId)}`, {
      method: 'PATCH',
      body: { status, evidence },
    });
    const nowIso = new Date().toISOString();
    setActions((prev) =>
      prev.map((a) =>
        a.action_id === actionId
          ? {
              ...a,
              status,
              evidence: evidence !== undefined ? evidence : a.evidence,
              verified_by: status === 'Closed' ? activeUser.name : a.verified_by,
              verified_at: status === 'Closed' ? nowIso : a.verified_at,
            }
          : a
      )
    );
  };

  const syncCardToSheets: SocContextValue['syncCardToSheets'] = (socId) => {
    if (isSheetsDownSimulated) {
      setCards((prev) =>
        prev.map((c) =>
          c.soc_id === socId
            ? {
                ...c,
                sync_status: 'failed',
                sync_attempts: c.sync_attempts + 1,
                sync_error: 'ชีตปลายทางยังคงไม่ตอบสนอง — พักรายการและลองใหม่แบบเว้นระยะ',
              }
            : c
        )
      );
      return { ok: false, error: 'Google Sheets ปลายทางล่ม (โหมดจำลอง)' };
    }
    const nowIso = new Date().toISOString();
    setCards((prev) =>
      prev.map((c) =>
        c.soc_id === socId
          ? {
              ...c,
              sync_status: 'synced',
              synced_at: nowIso,
              sync_attempts: c.sync_attempts + 1,
              sync_error: undefined,
            }
          : c
      )
    );
    appendEvent({ actor: 'system/worker', event_type: 'sheets_sync', soc_id: socId, duration_ms: 520, cost_thb: 0.02 });
    return { ok: true };
  };

  const retryAllPendingSync = () => {
    const pending = cards.filter(
      (c) => (c.status === '06_approved' || c.status === '07_report_approved') && c.sync_status !== 'synced'
    );
    let synced = 0;
    let failed = 0;
    for (const c of pending) {
      const r = syncCardToSheets(c.soc_id);
      if (r.ok) synced++;
      else failed++;
    }
    return { synced, failed };
  };

  const createReportDraft: SocContextValue['createReportDraft'] = (
    cadence,
    periodLabel,
    socIds,
    summaryNote,
    recipientEmails
  ) => {
    const id = `RPT-2612-${cadence[0]}${String(reports.length + 1).padStart(2, '0')}`;
    const pkg: ReportPackage = {
      report_id: id,
      cadence,
      site_id: activeUser.siteId === 'ALL' ? 'MM-434' : activeUser.siteId,
      period_label: periodLabel,
      report_version: 1,
      included_soc_ids: socIds,
      recipient_list: recipientEmails,
      summary_note: summaryNote,
      include_pdf_attachment: true,
      status: 'Draft',
    };
    syncServerMutation('/api/reports', {
      method: 'POST',
      body: {
        cadence,
        period_label: periodLabel,
        included_soc_ids: socIds,
        recipient_list: recipientEmails,
        summary_note: summaryNote,
        include_pdf_attachment: true,
      },
    });
    setReports((prev) => [pkg, ...prev]);
    return pkg;
  };

  const updateReportDraft: SocContextValue['updateReportDraft'] = (reportId, patch) => {
    syncServerMutation(`/api/reports/${encodeURIComponent(reportId)}`, {
      method: 'PATCH',
      body: patch,
    });
    setReports((prev) =>
      prev.map((r) => {
        if (r.report_id !== reportId) return r;
        const updated: ReportPackage = { ...r, ...patch };
        // Blueprint Page 3 & T04: Editing content, attachment, or recipients invalidates approval!
        const nextHash = computeReportApprovalHash({
          cadence: updated.cadence,
          period_label: updated.period_label,
          included_soc_ids: updated.included_soc_ids,
          recipient_list: updated.recipient_list,
          summary_note: updated.summary_note,
          include_pdf_attachment: updated.include_pdf_attachment,
        });
        if (r.status === 'Approved' && r.approval_hash && nextHash !== r.approval_hash) {
          return {
            ...updated,
            status: 'Draft',
            report_version: r.report_version + 1,
            approval_hash: undefined,
            approved_by: undefined,
            approved_at: undefined,
          };
        }
        return updated;
      })
    );
  };

  const approveReport: SocContextValue['approveReport'] = (reportId) => {
    const rpt = reports.find((r) => r.report_id === reportId);
    if (!rpt) return { ok: false, error: 'ไม่พบรายงาน' };
    if (rpt.included_soc_ids.length === 0) return { ok: false, error: 'ต้องมีบัตรที่อนุมัติแล้วอย่างน้อย 1 ใบ' };
    if (rpt.recipient_list.length === 0) return { ok: false, error: 'ต้องระบุผู้รับอีเมลอย่างน้อย 1 รายชื่อ' };

    const hash = computeReportApprovalHash({
      cadence: rpt.cadence,
      period_label: rpt.period_label,
      included_soc_ids: rpt.included_soc_ids,
      recipient_list: rpt.recipient_list,
      summary_note: rpt.summary_note,
      include_pdf_attachment: rpt.include_pdf_attachment,
    });
    const nowIso = new Date().toISOString();

    syncServerMutation(`/api/reports/${encodeURIComponent(reportId)}/approve`, {
      method: 'POST',
    });
    setReports((prev) =>
      prev.map((r) =>
        r.report_id === reportId
          ? {
              ...r,
              status: 'Approved',
              approval_hash: hash,
              approved_by: activeUser.name,
              approved_at: nowIso,
            }
          : r
      )
    );
    appendEvent({ actor: activeUser.id, event_type: 'report_approve', duration_ms: 110, cost_thb: 0 });
    return { ok: true };
  };

  const sendReport: SocContextValue['sendReport'] = (reportId) => {
    const rpt = reports.find((r) => r.report_id === reportId);
    if (!rpt) return { ok: false, error: 'ไม่พบรายงาน' };
    const currentHash = computeReportApprovalHash({
      cadence: rpt.cadence,
      period_label: rpt.period_label,
      included_soc_ids: rpt.included_soc_ids,
      recipient_list: rpt.recipient_list,
      summary_note: rpt.summary_note,
      include_pdf_attachment: rpt.include_pdf_attachment,
    });
    if (rpt.status !== 'Approved' || rpt.approval_hash !== currentHash) {
      return {
        ok: false,
        error: 'เนื้อหา ไฟล์แนบ หรือรายชื่อผู้รับมีการเปลี่ยนแปลงหลังอนุมัติ — ต้องอนุมัติรายงานใหม่ก่อนส่ง (T04)',
      };
    }

    syncServerMutation(`/api/reports/${encodeURIComponent(reportId)}/send`, {
      method: 'POST',
    });
    const nowIso = new Date().toISOString();
    setReports((prev) =>
      prev.map((r) =>
        r.report_id === reportId
          ? {
              ...r,
              status: 'Sent',
              sent_at: nowIso,
              provider_id: `MSG-${Math.floor(100000 + Math.random() * 900000)}-OK`,
              provider_status: 'accepted_by_provider',
            }
          : r
      )
    );
    // Mark included cards as 07_report_approved
    setCards((prev) =>
      prev.map((c) =>
        rpt.included_soc_ids.includes(c.soc_id) && c.status === '06_approved'
          ? { ...c, status: '07_report_approved' }
          : c
      )
    );
    appendEvent({ actor: activeUser.id, event_type: 'report_send', duration_ms: 780, cost_thb: 0.05 });
    return { ok: true };
  };

  const cancelReport = (reportId: string) => {
    syncServerMutation(`/api/reports/${encodeURIComponent(reportId)}/cancel`, {
      method: 'POST',
    });
    setReports((prev) =>
      prev.map((r) => (r.report_id === reportId ? { ...r, status: 'Cancelled' } : r))
    );
  };

  const addGlossaryEntry = (entry: Omit<GlossaryEntry, 'id'>) => {
    syncServerMutation('/api/glossary', {
      method: 'POST',
      body: entry,
    });
    setGlossary((prev) => [{ ...entry, id: `gl-${Date.now()}` }, ...prev]);
  };

  const removeGlossaryEntry = (id: string) => {
    syncServerMutation(`/api/glossary/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    setGlossary((prev) => prev.filter((g) => g.id !== id));
  };

  const addLocationNode = (node: Omit<LocationNode, 'id'>) => {
    syncServerMutation('/api/locations', {
      method: 'POST',
      body: {
        site_id: node.siteId,
        zone_group: node.zoneGroup,
        sub_area_th: node.subAreaTh,
        sub_area_en: node.subAreaEn,
        sub_area_ms: node.subAreaMs,
        code: node.code,
      },
    });
    setLocations((prev) => [...prev, { ...node, id: `LOC-${Date.now()}` }]);
  };

  const addRecipient = (contact: Omit<RecipientContact, 'id'>) => {
    syncServerMutation('/api/recipients', {
      method: 'POST',
      body: contact,
    });
    setRecipients((prev) => [...prev, { ...contact, id: `rec-${Date.now()}` }]);
  };

  const removeRecipient = (id: string) => {
    syncServerMutation(`/api/recipients/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    setRecipients((prev) => prev.filter((r) => r.id !== id));
  };

  const logRbacAttempt = (socId: string) => {
    appendEvent({
      actor: activeUser.id,
      event_type: 'rbac_403',
      soc_id: socId,
      duration_ms: 18,
      cost_thb: 0,
      error_code: '403_FORBIDDEN_SCOPE',
    });
  };

  const clearAutoSyncNotice = () => setAutoSyncNotice(null);

  const syncAllOfflineDrafts = async (): Promise<{ synced: number; failed: number }> => {
    if (isOfflineSimulated || isDeviceOffline || isSyncingDrafts || drafts.length === 0) {
      return { synced: 0, failed: 0 };
    }
    setIsSyncingDrafts(true);
    let synced = 0;
    let failed = 0;
    const snapshot = [...drafts];
    for (const draft of snapshot) {
      const res = await submitCard({
        client_id: draft.client_id,
        location_id: draft.location_id,
        shift: draft.shift,
        language: draft.language,
        input_method: draft.input_method,
        observed_at: draft.observed_at,
        raw_text: draft.raw_text,
        immediate_action: draft.immediate_action,
        image_data_url: draft.image_data_url,
        file_count: draft.file_count,
        runAiOcr: false, // Keep reconnect sync fast and resilient on weak rig links
      });
      if (res.ok) synced++;
      else failed++;
    }
    setIsSyncingDrafts(false);
    if (synced > 0) {
      setAutoSyncNotice(
        `ซิงก์ร่างออฟไลน์ขึ้นระบบอัตโนมัติแล้ว ${synced} ใบ${failed > 0 ? ` (ค้าง ${failed} ใบ)` : ''} — ใช้รหัส client_id เดิมกันบัตรซ้ำ`
      );
    }
    return { synced, failed };
  };

  // Auto-sync queued IndexedDB drafts immediately when connection returns
  useEffect(() => {
    if (!draftsHydrated) return;
    if (!isOfflineSimulated && !isDeviceOffline && drafts.length > 0 && !isSyncingDrafts) {
      void syncAllOfflineDrafts();
    }
  }, [isOfflineSimulated, isDeviceOffline, draftsHydrated]);

  const resetDemoData = () => {
    setCards(buildInitialCards());
    setDrafts([]);
    setActions(INITIAL_ACTIONS);
    setReports(buildInitialReports());
    setLocations(INITIAL_LOCATIONS);
    setGlossary(INITIAL_GLOSSARY);
    setRecipients(INITIAL_RECIPIENTS);
    setEvents(INITIAL_EVENTS);
    setIsOfflineSimulated(false);
    setIsSheetsDownSimulated(false);
  };

  const value = useMemo<SocContextValue>(
    () => ({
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
      syncAllOfflineDrafts,
      isSheetsDownSimulated,
      setIsSheetsDownSimulated,
      storageMode,
      storageBackend,
      isAuthenticatedSession,
      loginWithPassword,
      logoutSession,
      refreshFromServer,
      cards,
      drafts,
      actions,
      reports,
      locations,
      glossary,
      recipients,
      events,
      selectedCardId,
      setSelectedCardId,
      getLocationLabel,
      canAccessCard,
      saveOfflineDraft,
      deleteOfflineDraft,
      submitCard,
      runOcrForCard,
      confirmCard,
      simulateConcurrentRevisionBump,
      reviewCard,
      requestReopenCard,
      addActionItem,
      updateActionStatus,
      syncCardToSheets,
      retryAllPendingSync,
      createReportDraft,
      updateReportDraft,
      approveReport,
      sendReport,
      cancelReport,
      addGlossaryEntry,
      removeGlossaryEntry,
      addLocationNode,
      addRecipient,
      removeRecipient,
      logRbacAttempt,
      resetDemoData,
    }),
    [
      route,
      activeUser,
      isOfflineSimulated,
      isDeviceOffline,
      isSyncingDrafts,
      autoSyncNotice,
      isSheetsDownSimulated,
      storageMode,
      storageBackend,
      isAuthenticatedSession,
      cards,
      drafts,
      actions,
      reports,
      locations,
      glossary,
      recipients,
      events,
      selectedCardId,
    ]
  );

  return <SocContext.Provider value={value}>{children}</SocContext.Provider>;
}

export function useSocStore() {
  const ctx = useContext(SocContext);
  if (!ctx) throw new Error('useSocStore must be used inside SocProvider');
  return ctx;
}
