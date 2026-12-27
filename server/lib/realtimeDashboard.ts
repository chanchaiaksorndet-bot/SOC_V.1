import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { isGoogleSheetsConfigured, readGoogleSheetTabAsObjects } from '../integrations/sheets.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface SheetsLiveFeed {
  spreadsheet_id: string;
  spreadsheet_url: string;
  synced_at: string;
  source: 'google_sheets_live' | 'synced_sheet_snapshot';
  ptw: Array<Record<string, string>>;
  soc_pending: Array<Record<string, string>>;
  audit_list: Array<Record<string, string>>;
}

let cachedSnapshot: SheetsLiveFeed | null = null;
let liveSheetsCache: { data: SheetsLiveFeed; expiresAt: number } | null = null;

function loadBundledSnapshot(): SheetsLiveFeed {
  if (cachedSnapshot) return cachedSnapshot;
  const snapshotPath = path.resolve(__dirname, '..', 'data', 'sheetsLiveSnapshot.json');
  try {
    const raw = JSON.parse(fs.readFileSync(snapshotPath, 'utf8')) as Omit<SheetsLiveFeed, 'source'>;
    cachedSnapshot = {
      ...raw,
      source: 'synced_sheet_snapshot',
    };
  } catch {
    cachedSnapshot = {
      spreadsheet_id: '19JzNJ23EHuTLcfCSwhZWXmE3zWNQSgO_5rr-6eRaz6I',
      spreadsheet_url:
        'https://docs.google.com/spreadsheets/d/19JzNJ23EHuTLcfCSwhZWXmE3zWNQSgO_5rr-6eRaz6I/edit#gid=1974538522',
      synced_at: new Date().toISOString(),
      source: 'synced_sheet_snapshot',
      ptw: [],
      soc_pending: [],
      audit_list: [],
    };
  }
  return cachedSnapshot;
}

export async function getRealtimeSheetsFeed(forceRefresh = false): Promise<SheetsLiveFeed> {
  const fallback = loadBundledSnapshot();
  if (!isGoogleSheetsConfigured()) {
    return fallback;
  }

  if (!forceRefresh && liveSheetsCache && liveSheetsCache.expiresAt > Date.now()) {
    return liveSheetsCache.data;
  }

  try {
    const [ptw, socPending, auditList] = await Promise.all([
      readGoogleSheetTabAsObjects('PTW'),
      readGoogleSheetTabAsObjects("'SOC Pending Item'"),
      readGoogleSheetTabAsObjects("'Audit List'"),
    ]);

    const spreadsheetId = (process.env.GOOGLE_SHEETS_ID || fallback.spreadsheet_id).trim();
    const liveFeed: SheetsLiveFeed = {
      spreadsheet_id: spreadsheetId,
      spreadsheet_url: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
      synced_at: new Date().toISOString(),
      source: ptw || socPending || auditList ? 'google_sheets_live' : 'synced_sheet_snapshot',
      ptw: ptw && ptw.length > 0 ? ptw : fallback.ptw,
      soc_pending: socPending && socPending.length > 0 ? socPending : fallback.soc_pending,
      audit_list: auditList && auditList.length > 0 ? auditList : fallback.audit_list,
    };

    liveSheetsCache = {
      data: liveFeed,
      expiresAt: Date.now() + 15_000,
    };
    return liveFeed;
  } catch {
    return fallback;
  }
}

export function countByKey(
  rows: Array<Record<string, string>>,
  key: string
): Array<{ label: string; count: number }> {
  const map = new Map<string, number>();
  for (const r of rows) {
    const val = (r[key] || 'Unknown').trim() || 'Unknown';
    map.set(val, (map.get(val) || 0) + 1);
  }
  return Array.from(map.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count);
}

const modulesAggCache = new Map<string, ReturnType<typeof computeModulesAggregation>>();

export function buildModulesAggregation(params: {
  feed: SheetsLiveFeed;
  siteFilter: string;
  shiftFilter: string;
  todayIso: string;
}) {
  const cacheKey = `${params.feed.synced_at}|${params.feed.source}|${params.siteFilter}|${params.shiftFilter}|${params.todayIso}`;
  const cached = modulesAggCache.get(cacheKey);
  if (cached) return cached;
  const computed = computeModulesAggregation(params);
  if (modulesAggCache.size > 40) modulesAggCache.clear();
  modulesAggCache.set(cacheKey, computed);
  return computed;
}

function computeModulesAggregation(params: {
  feed: SheetsLiveFeed;
  siteFilter: string;
  shiftFilter: string;
  todayIso: string;
}) {
  const filterSite = (r: Record<string, string>) =>
    params.siteFilter === 'ALL' || !r.Site_ID || r.Site_ID === params.siteFilter;
  const filterShift = (r: Record<string, string>) =>
    params.shiftFilter === 'ALL' || !r.Shift || r.Shift === params.shiftFilter;

  const ptwRows = params.feed.ptw.filter((r) => filterSite(r) && filterShift(r));
  const pendingRows = params.feed.soc_pending.filter((r) => filterSite(r) && filterShift(r));
  const auditRows = params.feed.audit_list.filter((r) => filterSite(r));

  const ptwActive = ptwRows.filter((r) => r.Status === 'Active' || r.Status === 'Pending Sign-off').length;
  const ptwHighRisk = ptwRows.filter(
    (r) => r.Permit_Type === 'Hot Work' || r.Permit_Type === 'Confined Space'
  ).length;
  const ptwSuspended = ptwRows.filter((r) => r.Status === 'Suspended').length;
  const ptwSimopsHold = ptwRows.filter((r) => r.SIMOPS_Conflict === 'Hold - Review').length;
  const ptwClosed = ptwRows.filter((r) => r.Status === 'Closed').length;

  const pendingActionable = pendingRows.filter(
    (r) => r.Pending_Stage === '04_pending_review' || r.Pending_Stage === 'Action Open'
  ).length;
  const pendingHighCrit = pendingRows.filter(
    (r) => r.Severity === 'Critical' || r.Severity === 'High'
  ).length;
  const pendingOverdue = pendingRows.filter(
    (r) => Boolean(r.Due_Date) && r.Due_Date < params.todayIso
  ).length;
  const pendingReturned = pendingRows.filter((r) => r.Pending_Stage === '05_returned').length;
  const pendingVerify = pendingRows.filter((r) => r.Pending_Stage === 'Pending Verify').length;

  const auditOpen = auditRows.filter(
    (r) => r.Status === 'Open' || r.Status === 'In Progress' || r.Status === 'Overdue'
  ).length;
  const auditMajorNc = auditRows.filter((r) => r.Finding_Type === 'Major Non-Conformance').length;
  const auditOverdue = auditRows.filter((r) => r.Status === 'Overdue').length;
  const auditClosed = auditRows.filter((r) => r.Status === 'Closed').length;
  const auditCompliant = auditRows.filter((r) => r.Finding_Type === 'Compliant').length;

  return {
    spreadsheet_url: params.feed.spreadsheet_url,
    sheets_source: params.feed.source,
    sheets_synced_at: params.feed.synced_at,
    ptw: {
      total: ptwRows.length,
      active_or_pending: ptwActive,
      high_risk_permits: ptwHighRisk,
      suspended: ptwSuspended,
      simops_hold: ptwSimopsHold,
      closed: ptwClosed,
      closure_pct: ptwRows.length > 0 ? Number(((ptwClosed / ptwRows.length) * 100).toFixed(1)) : 0,
      by_type: countByKey(ptwRows, 'Permit_Type'),
      by_status: countByKey(ptwRows, 'Status'),
      rows: ptwRows,
    },
    soc_pending: {
      total: pendingRows.length,
      actionable: pendingActionable,
      high_critical: pendingHighCrit,
      overdue: pendingOverdue,
      returned: pendingReturned,
      pending_verify: pendingVerify,
      by_stage: countByKey(pendingRows, 'Pending_Stage'),
      by_severity: countByKey(pendingRows, 'Severity'),
      by_category: countByKey(pendingRows, 'Category'),
      rows: pendingRows,
    },
    audit_list: {
      total: auditRows.length,
      open_total: auditOpen,
      major_nc: auditMajorNc,
      overdue: auditOverdue,
      closed: auditClosed,
      compliant: auditCompliant,
      compliance_pct:
        auditRows.length > 0 ? Number(((auditCompliant / auditRows.length) * 100).toFixed(1)) : 0,
      closure_pct:
        auditRows.length > 0 ? Number(((auditClosed / auditRows.length) * 100).toFixed(1)) : 0,
      by_type: countByKey(auditRows, 'Audit_Type'),
      by_finding: countByKey(auditRows, 'Finding_Type'),
      by_status: countByKey(auditRows, 'Status'),
      rows: auditRows,
    },
  };
}
