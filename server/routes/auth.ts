import crypto from 'crypto';
import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { ShiftCode, UserRole } from '../../src/types/soc.ts';
import { getDb, requireDatabase } from '../db/client.ts';
import { users } from '../db/schema.ts';
import {
  clearSessionCookie,
  hashPassword,
  setSessionCookie,
  signAccessToken,
  verifyPassword,
} from '../lib/auth.ts';
import { recordSystemEvent } from '../lib/mappers.ts';
import { DistributedRateLimiter, maskActorForAudit } from '../lib/security.ts';
import { canManageSettings, requireAuthenticatedIfEnabled, resolveActor } from '../middleware/actor.ts';
import { wrapRouterAsync } from '../middleware/errorHandler.ts';

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(4).max(128),
});

const createUserSchema = z.object({
  email: z.string().trim().email().max(160),
  name: z.string().trim().min(2).max(120),
  role: z.enum(['crew', 'sshe_reviewer', 'sshe_admin', 'executive', 'it_settings']),
  site_id: z.string().trim().min(2).max(40),
  shift: z.enum(['Day', 'Night']).default('Day'),
  password: z.string().min(8).max(128),
});

const toggleUserSchema = z.object({
  is_active: z.boolean(),
});

// Brute-force guard on POST /api/auth/login (15 attempts / 5 min per IP; Redis-backed with bounded memory fallback)
const loginLimiter = new DistributedRateLimiter({
  namespace: 'auth_login',
  maxRequests: 15,
  windowMs: 5 * 60_000,
  maxBuckets: 2000,
});

const ROLE_LABELS_TH: Record<UserRole, string> = {
  crew: 'พนักงานหน้างาน',
  sshe_reviewer: 'ผู้ตรวจ SSHE',
  sshe_admin: 'ผู้ดูแลรายงาน SSHE',
  executive: 'ผู้บริหารแท่น (OIM)',
  it_settings: 'ผู้ดูแลบัญชี (Settings เท่านั้น)',
};

function mapUserPublic(row: typeof users.$inferSelect) {
  const role = row.role as UserRole;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role,
    roleLabelTh: ROLE_LABELS_TH[role] || role,
    siteId: row.siteId,
    siteLabel: row.siteId === 'ALL' ? 'ทุกแท่น (MM-434 & Bravo)' : row.siteId,
    shift: row.shift as ShiftCode,
    isActive: row.isActive,
    lastLoginAt: row.lastLoginAt?.toISOString(),
  };
}

export function createAuthRouter(): Router {
  const router = Router();
  router.use(requireDatabase);

  // POST /api/auth/login — Authenticate via scrypt + issue HttpOnly JWT cookie + Bearer token
  router.post('/login', async (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const rate = await loginLimiter.check(clientIp);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      return res.status(429).json({
        error: 'พยายามเข้าสู่ระบบเกินจำนวนที่กำหนด กรุณารอ 5 นาทีแล้วลองใหม่',
        code: 'LOGIN_RATE_LIMITED',
      });
    }

    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'กรุณากรอกอีเมลและรหัสผ่านให้ถูกต้อง' });
    }

    const email = parsed.data.email.toLowerCase();
    const db = getDb();
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);

    if (!user || !user.isActive || !verifyPassword(parsed.data.password, user.passwordHash)) {
      await recordSystemEvent(db, {
        actor: maskActorForAudit(email),
        event_type: 'auth_login_failed',
        error_code: '401_INVALID_CREDENTIALS',
      });
      return res.status(401).json({
        error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง หรือบัญชีถูกระงับการใช้งาน',
        code: 'INVALID_CREDENTIALS',
      });
    }

    const now = new Date();
    await db.update(users).set({ lastLoginAt: now }).where(eq(users.id, user.id));

    const token = signAccessToken({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role as UserRole,
      siteId: user.siteId,
      shift: user.shift as ShiftCode,
    });

    setSessionCookie(res, token);
    await recordSystemEvent(db, { actor: user.id, event_type: 'auth_login' });

    return res.json({
      user: mapUserPublic({ ...user, lastLoginAt: now }),
      token,
    });
  });

  // POST /api/auth/logout — Clear HttpOnly session cookie
  router.post('/logout', (_req, res) => {
    clearSessionCookie(res);
    return res.json({ ok: true });
  });

  // GET /api/auth/me — Return currently authenticated JWT user
  router.get('/me', async (req, res) => {
    const actor = resolveActor(req);
    if (!actor.authenticated) {
      return res.status(401).json({ authenticated: false, error: 'ยังไม่ได้เข้าสู่ระบบ' });
    }
    const db = getDb();
    const [user] = await db.select().from(users).where(eq(users.id, actor.id)).limit(1);
    if (!user || !user.isActive) {
      clearSessionCookie(res);
      return res.status(401).json({ authenticated: false, error: 'บัญชีถูกระงับหรือไม่มีอยู่ในระบบ' });
    }
    return res.json({ authenticated: true, user: mapUserPublic(user) });
  });

  // GET /api/auth/users — List user directory (Admin / IT Settings only; requires JWT when AUTH_REQUIRED=true)
  router.get('/users', requireAuthenticatedIfEnabled, async (req, res) => {
    const actor = resolveActor(req);
    if (!canManageSettings(actor)) {
      return res.status(403).json({ error: '403 Forbidden: เฉพาะผู้ดูแลระบบและ IT Settings เท่านั้น' });
    }
    const db = getDb();
    const rows = await db.select().from(users).orderBy(desc(users.createdAt));
    return res.json({ users: rows.map(mapUserPublic) });
  });

  // POST /api/auth/users — Create a new user account (Admin / IT Settings only; requires JWT when AUTH_REQUIRED=true)
  router.post('/users', requireAuthenticatedIfEnabled, async (req, res) => {
    const actor = resolveActor(req);
    if (!canManageSettings(actor)) {
      return res.status(403).json({ error: '403 Forbidden: เฉพาะผู้ดูแลระบบและ IT Settings เท่านั้น' });
    }
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'ข้อมูลบัญชีผู้ใช้ไม่ถูกต้อง (รหัสผ่านต้องมีอย่างน้อย 8 อักษร)',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const email = parsed.data.email.toLowerCase();
    const db = getDb();
    const [dup] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (dup) {
      return res.status(409).json({ error: 'อีเมลนี้มีอยู่ในระบบแล้ว' });
    }

    const id = `usr-${crypto.randomBytes(4).toString('hex')}`;
    const [created] = await db
      .insert(users)
      .values({
        id,
        email,
        name: parsed.data.name,
        role: parsed.data.role,
        siteId: parsed.data.site_id.toUpperCase(),
        shift: parsed.data.shift,
        passwordHash: hashPassword(parsed.data.password),
        isActive: true,
      })
      .returning();

    return res.status(201).json({ user: mapUserPublic(created) });
  });

  // PATCH /api/auth/users/:id/status — Enable or deactivate a user account
  router.patch('/users/:id/status', requireAuthenticatedIfEnabled, async (req, res) => {
    const actor = resolveActor(req);
    if (!canManageSettings(actor)) {
      return res.status(403).json({ error: '403 Forbidden' });
    }
    const parsed = toggleUserSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'ข้อมูลสถานะไม่ถูกต้อง' });

    const db = getDb();
    const [updated] = await db
      .update(users)
      .set({ isActive: parsed.data.is_active })
      .where(eq(users.id, req.params.id))
      .returning();

    if (!updated) return res.status(404).json({ error: 'ไม่พบบัญชีผู้ใช้' });
    return res.json({ user: mapUserPublic(updated) });
  });

  return wrapRouterAsync(router);
}
