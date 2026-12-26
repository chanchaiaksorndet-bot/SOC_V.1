export type RoutePath =
  | '/user/create'
  | '/user/review'
  | '/user/history'
  | '/admin/review'
  | '/admin/reports'
  | '/admin/settings'
  | '/dashboard';

export type LanguageCode = 'th' | 'en' | 'ms';
export type ShiftCode = 'Day' | 'Night';
export type InputMethod = 'photo' | 'pdf' | 'handwriting' | 'smart_form';

// Exact 7 lifecycle statuses from Blueprint Page 2
export type CardStatus =
  | '01_draft'
  | '02_received'
  | '03_pending_confirm'
  | '04_pending_review'
  | '05_returned'
  | '06_approved'
  | '07_report_approved';

export type SSHECategory =
  | 'Lifting & Rigging'
  | 'Working at Height'
  | 'Housekeeping & Slips'
  | 'Dropped Objects'
  | 'PPE & Behavior'
  | 'Equipment Integrity'
  | 'Permit & LOTO'
  | 'Positive Observation';

export type SeverityLevel = 'Low' | 'Medium' | 'High' | 'Critical';

export type ActionStatus = 'Open' | 'In Progress' | 'Pending Verify' | 'Closed';

export type SyncStatus = 'not_queued' | 'queued' | 'synced' | 'failed';

export type UserRole =
  | 'crew'
  | 'sshe_reviewer'
  | 'sshe_admin'
  | 'executive'
  | 'it_settings';

export interface DemoUser {
  id: string;
  name: string;
  role: UserRole;
  roleLabelTh: string;
  siteId: string; // 'RIG-ALPHA' | 'RIG-BRAVO' | 'ALL'
  siteLabel: string;
  shift: ShiftCode;
}

export interface LocationNode {
  id: string;
  siteId: string;
  zoneGroup: 'Rig' | 'รอบแท่น' | 'Supply Vessel';
  subAreaTh: string;
  subAreaEn: string;
  subAreaMs: string;
  code: string;
}

export interface GlossaryEntry {
  id: string;
  term: string;
  th: string;
  en: string;
  ms: string;
  context: string;
  approvedBy: string;
}

export interface ActionItem {
  action_id: string;
  soc_id: string;
  description: string;
  owner: string;
  due_date: string; // YYYY-MM-DD
  status: ActionStatus;
  evidence?: string;
  verified_by?: string;
  verified_at?: string;
}

export interface ReviewHistoryEntry {
  revision: number;
  actor: string;
  action: 'created' | 'confirmed' | 'ai_translated' | 'returned' | 'approved' | 'reopened' | 'conflict_rejected';
  timestamp: string;
  note?: string;
}

export interface SOCCard {
  // Group 1: Card & Author
  soc_id: string;
  client_id: string; // Idempotency UUID generated on client once
  site_id: string;
  location_id: string;
  shift: ShiftCode;
  report_date: string; // Offshore operational report date (handles night-shift midnight crossover)
  observed_at: string; // ISO UTC
  submitted_at?: string; // ISO UTC
  author_id: string;
  author_name: string;
  language: LanguageCode;
  input_method: InputMethod;
  status: CardStatus;

  // Group 2: Content & File
  file_id?: string;
  image_data_url?: string; // Stored locally for prototype; represents Private Bucket reference
  file_count: number;
  raw_text: string; // AI first read before human edit (preserved for CER!)
  confirmed_text: string; // User-confirmed source text
  immediate_action: string;
  model_version?: string;
  illegible_flag?: boolean;
  needs_human_transcribe?: boolean;
  blur_warning?: boolean;

  // Group 3: Review
  translation_draft: string; // AI draft translation before SSHE edit
  immediate_action_en?: string;
  approved_en: string; // SSHE-approved final English
  suggested_category?: SSHECategory;
  category?: SSHECategory;
  suggested_severity?: SeverityLevel;
  severity?: SeverityLevel;
  revision: number;
  reviewer_id?: string;
  reviewer_name?: string;
  reviewed_at?: string;
  return_reason?: string;
  return_field?: string;
  negation_alert?: string[]; // Highlighted negation words for reviewer safety check
  ai_translation_accurate?: boolean; // Ground-truth check recorded on review (for >=96% KPI)
  ai_category_accurate?: boolean; // Ground-truth check recorded on review (for >=90% KPI)
  critical_error_caught?: boolean; // e.g., caught dropped "not yet"

  // Group 5: Sync state
  sync_status: SyncStatus;
  synced_at?: string;
  sync_attempts: number;
  sync_error?: string;

  // Audit trail
  history: ReviewHistoryEntry[];
}

export type ReportCadence = 'Daily' | 'Weekly' | 'Monthly';
export type ReportStatus = 'Draft' | 'Approved' | 'Sent' | 'Cancelled';

export interface ReportPackage {
  report_id: string;
  cadence: ReportCadence;
  site_id: string;
  period_label: string;
  report_version: number;
  included_soc_ids: string[];
  recipient_list: string[];
  summary_note: string;
  include_pdf_attachment: boolean;
  status: ReportStatus;
  approval_hash?: string; // Hash of content+recipients+attachment at approval time (T04 gate)
  approved_by?: string;
  approved_at?: string;
  sent_at?: string;
  provider_id?: string;
  provider_status?: 'accepted_by_provider' | 'delivered_confirmed' | 'paused_unverified';
}

export interface SystemEventLog {
  event_id: string;
  actor: string;
  event_time: string;
  event_type:
    | 'ocr_run'
    | 'translate_run'
    | 'card_submit'
    | 'idempotent_hit'
    | 'card_confirm'
    | 'card_approve'
    | 'card_return'
    | 'conflict_409'
    | 'rbac_403'
    | 'sheets_sync'
    | 'report_approve'
    | 'report_send';
  soc_id?: string;
  duration_ms: number;
  cost_thb: number;
  error_code?: string;
}

export interface RecipientContact {
  id: string;
  name: string;
  role: string;
  email: string;
  site_id: string;
  cadences: ReportCadence[];
}

export const STATUS_META: Record<
  CardStatus,
  { code: string; labelTh: string; labelEn: string; tone: 'neutral' | 'amber' | 'blue' | 'red' | 'green' }
> = {
  '01_draft': { code: '01', labelTh: 'ร่าง / รอส่ง', labelEn: 'Draft / Offline', tone: 'neutral' },
  '02_received': { code: '02', labelTh: 'รับแล้ว', labelEn: 'Received', tone: 'blue' },
  '03_pending_confirm': { code: '03', labelTh: 'รอยืนยันต้นฉบับ', labelEn: 'Pending Confirm', tone: 'amber' },
  '04_pending_review': { code: '04', labelTh: 'รอ SSHE ตรวจ', labelEn: 'Pending Review', tone: 'blue' },
  '05_returned': { code: '05', labelTh: 'ส่งกลับแก้ไข', labelEn: 'Returned', tone: 'red' },
  '06_approved': { code: '06', labelTh: 'อนุมัติบัตรแล้ว', labelEn: 'Card Approved', tone: 'green' },
  '07_report_approved': { code: '07', labelTh: 'อนุมัติส่งรายงานแล้ว', labelEn: 'Report Approved', tone: 'green' },
};

export const SSHE_CATEGORIES: SSHECategory[] = [
  'Lifting & Rigging',
  'Working at Height',
  'Housekeeping & Slips',
  'Dropped Objects',
  'PPE & Behavior',
  'Equipment Integrity',
  'Permit & LOTO',
  'Positive Observation',
];

export const SEVERITY_LEVELS: SeverityLevel[] = ['Low', 'Medium', 'High', 'Critical'];
