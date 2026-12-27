import type { Request } from 'express';
import type { UserRole } from '../../src/types/soc.ts';

export interface ActorContext {
  id: string;
  name: string;
  role: UserRole;
  siteId: string; // 'RIG-ALPHA' | 'RIG-BRAVO' | 'ALL'
}

const VALID_ROLES = new Set<UserRole>([
  'crew',
  'sshe_reviewer',
  'sshe_admin',
  'executive',
  'it_settings',
]);

/**
 * Phase 1 actor resolver: reads role & site scope from request headers.
 * Designed as a clean seam to swap in verified JWT / OIDC SSO claims in Phase 2.
 */
export function resolveActor(req: Request): ActorContext {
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

  return { id, name, role, siteId };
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

export function canReviewCards(actor: ActorContext): boolean {
  return actor.role === 'sshe_reviewer' || actor.role === 'sshe_admin';
}

export function canManageReports(actor: ActorContext): boolean {
  return actor.role === 'sshe_reviewer' || actor.role === 'sshe_admin';
}

export function canManageSettings(actor: ActorContext): boolean {
  return actor.role === 'sshe_admin' || actor.role === 'it_settings';
}
