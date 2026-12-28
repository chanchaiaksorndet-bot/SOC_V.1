import crypto from 'crypto';
import type { DbActionItem, DbSocCard } from '../db/schema.ts';
import { sanitizeSheetCell } from '../lib/security.ts';

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
}

let cachedAccessToken: { token: string; expiresAtMs: number } | null = null;

function parseServiceAccount(): ServiceAccountCreds | null {
  const rawJson = (process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as Partial<ServiceAccountCreds>;
      if (parsed.client_email && parsed.private_key) {
        return {
          client_email: parsed.client_email,
          private_key: parsed.private_key.replace(/\\n/g, '\n'),
        };
      }
    } catch {
      return null;
    }
  }

  const email = (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '').trim();
  const key = (process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || '').trim().replace(/\\n/g, '\n');
  if (email && key) {
    return { client_email: email, private_key: key };
  }
  return null;
}

export function isGoogleSheetsConfigured(): boolean {
  return Boolean((process.env.GOOGLE_SHEETS_ID || '').trim() && parseServiceAccount());
}

/**
 * Formats one row for Google Sheets tab `SOC_Approved` (Blueprint Page 5 contract).
 */
export function formatSocApprovedRow(card: DbSocCard, syncedAtIso: string): Array<string | number> {
  return [
    card.socId,
    card.reportDate,
    card.shift,
    card.siteId,
    card.locationId,
    card.language.toUpperCase(),
    card.approvedEn || card.translationDraft,
    card.category || card.suggestedCategory || '',
    card.severity || card.suggestedSeverity || '',
    card.immediateActionEn || card.immediateAction || 'Pending clarification',
    `r${card.revision}`,
    card.reviewerName || '',
    syncedAtIso,
  ].map(sanitizeSheetCell);
}

/**
 * Formats one row for Google Sheets tab `Actions` linked back by SOC ID (Blueprint Page 5 contract).
 */
export function formatActionRow(action: DbActionItem): Array<string> {
  return [
    action.actionId,
    action.socId,
    action.description,
    action.owner,
    action.dueDate,
    action.status,
    action.evidence || '',
    action.verifiedBy || '',
    action.verifiedAt ? action.verifiedAt.toISOString() : '',
  ].map((v) => String(sanitizeSheetCell(v)));
}

async function getGoogleAccessToken(): Promise<string> {
  if (cachedAccessToken && cachedAccessToken.expiresAtMs > Date.now() + 60_000) {
    return cachedAccessToken.token;
  }

  const creds = parseServiceAccount();
  if (!creds) {
    throw new Error('Google Service Account credentials are not configured.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: creds.client_email,
      scope: 'https://www.googleapis.com/auth/spreadsheets',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  ).toString('base64url');

  const signingInput = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  const signature = signer.sign(creds.private_key).toString('base64url');
  const assertion = `${signingInput}.${signature}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`Google OAuth token exchange failed (${tokenRes.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await tokenRes.json()) as { access_token: string; expires_in?: number };
  cachedAccessToken = {
    token: data.access_token,
    expiresAtMs: Date.now() + (data.expires_in || 3600) * 1000,
  };
  return data.access_token;
}

/**
 * Idempotent Upsert by primary ID in Column A (Blueprint Page 6: never duplicate rows on retry).
 */
async function upsertSheetRow(params: {
  spreadsheetId: string;
  tabName: string;
  lastCol: string;
  primaryKey: string;
  values: Array<string | number>;
}): Promise<{ operation: 'updated' | 'appended'; rowNumber?: number }> {
  const token = await getGoogleAccessToken();
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(params.spreadsheetId)}`;

  // 1. Read Column A to check whether primaryKey already exists
  const readUrl = `${base}/values/${encodeURIComponent(`${params.tabName}!A:A`)}`;
  const readRes = await fetch(readUrl, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!readRes.ok) {
    const errText = await readRes.text();
    throw new Error(`Google Sheets read failed (${readRes.status}): ${errText.slice(0, 200)}`);
  }
  const readData = (await readRes.json()) as { values?: string[][] };
  const colA = readData.values || [];
  const existingIdx = colA.findIndex((row) => row[0] === params.primaryKey);

  if (existingIdx >= 0) {
    const rowNumber = existingIdx + 1;
    const range = `${params.tabName}!A${rowNumber}:${params.lastCol}${rowNumber}`;
    const updateUrl = `${base}/values/${encodeURIComponent(range)}?valueInputOption=RAW`;
    const putRes = await fetch(updateUrl, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: [params.values] }),
    });
    if (!putRes.ok) {
      const errText = await putRes.text();
      throw new Error(`Google Sheets update failed (${putRes.status}): ${errText.slice(0, 200)}`);
    }
    return { operation: 'updated', rowNumber };
  }

  const appendRange = `${params.tabName}!A:${params.lastCol}`;
  const appendUrl = `${base}/values/${encodeURIComponent(appendRange)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
  const postRes = await fetch(appendUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ values: [params.values] }),
  });
  if (!postRes.ok) {
    const errText = await postRes.text();
    throw new Error(`Google Sheets append failed (${postRes.status}): ${errText.slice(0, 200)}`);
  }
  return { operation: 'appended' };
}

export async function syncCardAndActionsToSheets(
  card: DbSocCard,
  relatedActions: DbActionItem[],
  syncedAtIso: string
): Promise<{
  mode: 'google_sheets_v4' | 'staged_no_credentials';
  cardOperation?: 'updated' | 'appended';
  actionsSynced: number;
}> {
  if (!isGoogleSheetsConfigured()) {
    return {
      mode: 'staged_no_credentials',
      actionsSynced: relatedActions.length,
    };
  }

  const spreadsheetId = process.env.GOOGLE_SHEETS_ID!.trim();
  const cardTab = process.env.GOOGLE_SHEETS_APPROVED_TAB?.trim() || 'SOC_Approved';
  const actionsTab = process.env.GOOGLE_SHEETS_ACTIONS_TAB?.trim() || 'Actions';

  const cardResult = await upsertSheetRow({
    spreadsheetId,
    tabName: cardTab,
    lastCol: 'M',
    primaryKey: card.socId,
    values: formatSocApprovedRow(card, syncedAtIso),
  });

  for (const act of relatedActions) {
    await upsertSheetRow({
      spreadsheetId,
      tabName: actionsTab,
      lastCol: 'I',
      primaryKey: act.actionId,
      values: formatActionRow(act),
    });
  }

  return {
    mode: 'google_sheets_v4',
    cardOperation: cardResult.operation,
    actionsSynced: relatedActions.length,
  };
}

/**
 * Reads rows from a named Google Sheets tab as array of key-value objects (header row = keys).
 * Returns null if Google Sheets credentials are not configured or read fails.
 */
export async function readGoogleSheetTabAsObjects(
  tabName: string,
  rangeSuffix = 'A1:N500'
): Promise<Array<Record<string, string>> | null> {
  if (!isGoogleSheetsConfigured()) return null;
  const spreadsheetId = process.env.GOOGLE_SHEETS_ID!.trim();
  const token = await getGoogleAccessToken();
  const range = `${tabName}!${rangeSuffix}`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { values?: string[][] };
  const rows = data.values || [];
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => String(h || '').trim());
  return rows.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = String(r[idx] ?? '');
    });
    return obj;
  });
}
