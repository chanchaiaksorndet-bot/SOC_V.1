import crypto from 'crypto';
import type { Request, Response } from 'express';
import type { ShiftCode, UserRole } from '../../src/types/soc.ts';

export const SESSION_COOKIE_NAME = 'smart_soc_session';

export interface AuthTokenPayload {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
  siteId: string;
  shift: ShiftCode;
  iat: number;
  exp: number;
}

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

export function isJwtSecretConfigured(): boolean {
  return Boolean((process.env.AUTH_JWT_SECRET || '').trim().length >= 16);
}

export function isAuthRequired(): boolean {
  return process.env.AUTH_REQUIRED === 'true';
}

/**
 * Fail-fast guard for production deployments: refuses to run with an ephemeral
 * in-memory JWT secret when AUTH_REQUIRED=true in NODE_ENV=production.
 */
export function assertProductionAuthConfig(): void {
  if (process.env.NODE_ENV === 'production' && isAuthRequired() && !isJwtSecretConfigured()) {
    throw new Error(
      'SECURITY_CONFIG_ERROR: AUTH_JWT_SECRET (>=16 chars, recommended 32+ hex) is required in production when AUTH_REQUIRED=true.'
    );
  }
}

function getSigningSecret(): string {
  const envSecret = (process.env.AUTH_JWT_SECRET || '').trim();
  if (envSecret.length >= 16) return envSecret;
  return EPHEMERAL_FALLBACK_SECRET;
}

export function getSessionTtlSec(): number {
  return Math.max(300, Number(process.env.AUTH_SESSION_TTL_SEC || 8 * 60 * 60));
}

// === Password Hashing (Node built-in scrypt with per-user random salt) ===
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  const expected = Buffer.from(hexHash, 'hex');
  const actual = crypto.scryptSync(password, salt, expected.length);
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

// === HS256 Signed JWT (zero external deps, timing-safe signature verification) ===
function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function signAccessToken(
  user: Omit<AuthTokenPayload, 'iat' | 'exp'>,
  ttlSec = getSessionTtlSec(),
  secretOverride?: string
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: AuthTokenPayload = {
    ...user,
    iat: nowSec,
    exp: nowSec + ttlSec,
  };
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${headerB64}.${payloadB64}`;
  const sig = crypto
    .createHmac('sha256', secretOverride || getSigningSecret())
    .update(signingInput)
    .digest('base64url');
  return `${signingInput}.${sig}`;
}

export function verifyAccessToken(token: string, secretOverride?: string): AuthTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  try {
    const signingInput = `${headerB64}.${payloadB64}`;
    const expectedSig = crypto
      .createHmac('sha256', secretOverride || getSigningSecret())
      .update(signingInput)
      .digest('base64url');
    const a = Buffer.from(sigB64, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    const payload = JSON.parse(base64UrlDecode(payloadB64)) as AuthTokenPayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.sub || !payload.role || typeof payload.exp !== 'number' || payload.exp <= nowSec) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

// === Short-lived HMAC Signature for Private File Downloads (60s default) ===
export function signFileDownloadToken(fileId: string, actorId: string, ttlSec = 60, secretOverride?: string): {
  exp: number;
  sig: string;
} {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const sig = crypto
    .createHmac('sha256', secretOverride || getSigningSecret())
    .update(`file:${fileId}:${actorId}:${exp}`)
    .digest('base64url');
  return { exp, sig };
}

export function verifyFileDownloadToken(
  fileId: string,
  actorId: string,
  exp: number,
  sig: string,
  secretOverride?: string
): boolean {
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(exp) || exp <= nowSec) return false;
  const expected = crypto
    .createHmac('sha256', secretOverride || getSigningSecret())
    .update(`file:${fileId}:${actorId}:${exp}`)
    .digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// === Cookie & Header Extraction ===
export function parseCookies(cookieHeader?: string): Record<string, string> {
  const map: Record<string, string> = {};
  if (!cookieHeader) return map;
  for (const pair of cookieHeader.split(';')) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    try {
      map[key] = decodeURIComponent(val);
    } catch {
      map[key] = val;
    }
  }
  return map;
}

export function extractTokenFromRequest(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }
  return null;
}

export function setSessionCookie(res: Response, token: string): void {
  const maxAge = getSessionTtlSec();
  const isProd = process.env.NODE_ENV === 'production';
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
    isProd ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isProd) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res: Response): void {
  const isProd = process.env.NODE_ENV === 'production';
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    isProd ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isProd) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}
