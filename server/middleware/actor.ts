import type { NextFunction, Request, Response } from 'express';
import type { ShiftCode, UserRole } from '../../src/types/soc.ts';
import {
  extractTokenFromRequest,
  isAuthRequired,
  verifyAccessToken,
} from '../lib/auth.ts';

export interface ActorContext {
  id: string;
  name: string;
  email?: string;
  role: UserRole;
  siteId: string; // 'RIG-ALPHA' | 'RIG-BRAVO' | 'ALL'
  shift?: ShiftCode;
  authenticated: boolean;
}

const VALID_ROLES = new Set<UserRole>([
  'crew',
  'sshe_reviewer',
  'sshe_admin',
  'executive',
  'it_settings',
]);

/**
 * Phase 2 actor resolver:
 * 1. Cryptographically verifies JWT from Authorization Bearer or HttpOnly cookie first.
 * 2. When authenticated via JWT, actor headers are IGNORED (prevents role/site spoofing).
 * 3. If unauthenticated and AUTH_REQUIRED !== 'true', falls back to pilot demo headers.
 */
export function resolveActor(req: Request): ActorContext {
  const token = extractTokenFromRequest(req);
  if (token) {
    const claims = verifyAccessToken(token);
    if (claims && VALID_ROLES.has(claims.role)) {
      return {
        id: claims.sub,
        name: claims.name,
        email: claims.email,
        role: claims.role,
        siteId: claims.siteId,
        shift: claims.shift,
        authenticated: true,
      };
    }
  }

  const rawRole = String(req.headers['x-actor-role'] || 'crew').trim() as UserRole;
  const role: UserRole = VALID_ROLES.has(rawRole) ? rawRole : 'crew';
  const id = String(req.headers['x-actor-id'] || 'usr-anonymous').trim().slice(0, 80);
  const rawName = String(req.headers['x-actor-name'] || id).trim();
  let decodedName = rawName;
  try {
    decodedName = decodeURIComponent(rawName);
  } catch {
    decodedName = rawName;
  }
  const name = decodedName.slice(0, 120);
  const siteId = String(req.headers['x-actor-site'] || 'RIG-ALPHA').trim().toUpperCase().slice(0, 40);

  return { id, name, role, siteId, authenticated: false };
}

/**
 * Enforces strict JWT authentication when AUTH_REQUIRED=true.
 */
export function requireAuthenticatedIfEnabled(req: Request, res: Response, next: NextFunction) {
  if (!isAuthRequired()) return next();
  const actor = resolveActor(req);
  if (!actor.authenticated) {
    return res.status(401).json({
      error: 'กรุณาเข้าสู่ระบบด้วยบัญชีองค์กรก่อนใช้งาน (401 Unauthorized)',
      code: 'AUTH_REQUIRED',
    });
  }
  return next();
}

export interface AccessDecision {
  allowed: boolean;
  reason?: string;
}

export function assertCardAccess(
  actor: ActorContext,
  card: { siteId: string; authorId: string }
): AccessDecision {
  // Blueprint Page 3: Separation of Duties — IT Settings admin cannot read SOC cards
  if (actor.role === 'it_settings') {
    return {
      allowed: false,
      reason: '403 Forbidden: สิทธิ์ผู้ดูแลบัญชี (Settings) ไม่ได้รับอนุญาตให้อ่านเนื้อหาบัตร SOC โดยอัตโนมัติ (Separation of Duties)',
    };
  }

  // Blueprint Page 3 & T04: Multi-rig site scope enforcement
  if (actor.siteId !== 'ALL' && card.siteId !== actor.siteId) {
    return {
      allowed: false,
      reason: `403 Forbidden: บัญชีของคุณมีขอบเขตเฉพาะ ${actor.siteId} ไม่สามารถเข้าถึงบัตรของ ${card.siteId} ได้`,
    };
  }

  // Blueprint Page 3 & T04: Crew can access only their own cards
  if (actor.role === 'crew' && card.authorId !== actor.id) {
    return {
      allowed: false,
      reason: '403 Forbidden: พนักงานหน้างานสามารถเปิดดูเฉพาะบัตรของตนเองเท่านั้น',
    };
  }

  return { allowed: true };
}

export function assertFileAccess(
  actor: ActorContext,
  file: { siteId: string; uploaderId: string }
): AccessDecision {
  // Blueprint Page 3: IT Settings admin cannot read SOC card files
  if (actor.role === 'it_settings') {
    return {
      allowed: false,
      reason: '403 Forbidden: ผู้ดูแลบัญชี (Settings) ไม่ได้รับสิทธิ์เปิดดูภาพต้นฉบับบัตร SOC',
    };
  }
  // Blueprint Page 3: Executive dashboard hides original card photos by default
  if (actor.role === 'executive') {
    return {
      allowed: false,
      reason: '403 Forbidden: บัญชีผู้บริหารซ่อนภาพต้นฉบับโดยค่าเริ่มต้นตามนโยบายความเป็นส่วนตัว',
    };
  }
  if (actor.siteId !== 'ALL' && file.siteId !== actor.siteId) {
    return {
      allowed: false,
      reason: `403 Forbidden: ขอบเขตแท่น ${actor.siteId} ไม่สามารถเข้าถึงไฟล์ของ ${file.siteId} ได้`,
    };
  }
  if (actor.role === 'crew' && file.uploaderId !== actor.id) {
    return {
      allowed: false,
      reason: '403 Forbidden: พนักงานหน้างานเปิดดูได้เฉพาะไฟล์ต้นฉบับของตนเองเท่านั้น',
    };
  }
  return { allowed: true };
}

export function canReviewCards(actor: ActorContext): boolean {
  return actor.role === 'sshe_reviewer' || actor.role === 'sshe_admin';
}

export function canManageReports(actor: ActorContext): boolean {
  return actor.role === 'sshe_reviewer' || actor.role === 'sshe_admin';
}

export function canManageSettings(actor: ActorContext): boolean {
  return actor.role === 'sshe_admin' || actor.role === 'it_settings';
}
