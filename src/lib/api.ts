const PASSCODE_STORAGE_KEY = 'smart_soc_api_passcode_v1';
const AUTH_TOKEN_STORAGE_KEY = 'smart_soc_jwt_token_v1';

/**
 * Base URL for API calls.
 * - Empty string ("") when deployed together on Railway or running locally.
 * - Set VITE_API_BASE_URL (e.g. "https://soc-api.up.railway.app") when deploying
 *   the frontend separately on Vercel and the API on Railway.
 */
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalized}`;
}

export function getStoredPasscode(): string {
  try {
    return sessionStorage.getItem(PASSCODE_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredPasscode(code: string): void {
  try {
    const trimmed = code.trim();
    if (trimmed) {
      sessionStorage.setItem(PASSCODE_STORAGE_KEY, trimmed);
    } else {
      sessionStorage.removeItem(PASSCODE_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export interface ActorHeaderInfo {
  id: string;
  name: string;
  role: string;
  siteId: string;
}

export function getStoredAuthToken(): string {
  try {
    return sessionStorage.getItem(AUTH_TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredAuthToken(token: string): void {
  try {
    const trimmed = token.trim();
    if (trimmed) {
      sessionStorage.setItem(AUTH_TOKEN_STORAGE_KEY, trimmed);
    } else {
      sessionStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getApiHeaders(actor?: ActorHeaderInfo): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const token = getStoredAuthToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const passcode = getStoredPasscode();
  if (passcode) {
    headers['X-API-Passcode'] = passcode;
  }
  if (actor) {
    headers['X-Actor-Id'] = actor.id;
    headers['X-Actor-Name'] = encodeURIComponent(actor.name);
    headers['X-Actor-Role'] = actor.role;
    headers['X-Actor-Site'] = actor.siteId;
  }
  return headers;
}

export interface ApiHealthInfo {
  status: string;
  model?: string;
  ai_configured?: boolean;
  passcode_required?: boolean;
  auth?: {
    required: boolean;
    jwt_secret_configured: boolean;
  };
  storage?: {
    backend: 's3' | 'local_private';
  };
  integrations?: {
    sheets_configured: boolean;
    email_configured: boolean;
    email_sending_enabled: boolean;
  };
  database?: {
    configured: boolean;
    connected: boolean;
    latency_ms?: number;
  };
  redis?: {
    configured: boolean;
    connected: boolean;
    latency_ms?: number;
  };
}

export async function fetchApiHealth(): Promise<ApiHealthInfo | null> {
  try {
    const res = await fetch(apiUrl('/api/health'));
    if (!res.ok) return null;
    return (await res.json()) as ApiHealthInfo;
  } catch {
    return null;
  }
}
