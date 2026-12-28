import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, requireDatabase } from '../db/client.ts';
import { socFiles } from '../db/schema.ts';
import { isAuthRequired, signFileDownloadToken, verifyFileDownloadToken } from '../lib/auth.ts';
import { recordSystemEvent } from '../lib/mappers.ts';
import {
  createS3PresignedDownloadUrl,
  readPrivateLocalFile,
  storePrivateFile,
} from '../lib/storage.ts';
import { assertFileAccess, requireAuthenticatedIfEnabled, resolveActor } from '../middleware/actor.ts';
import { wrapRouterAsync } from '../middleware/errorHandler.ts';

const ALLOWED_FILE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
]);

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

const uploadFileSchema = z.object({
  data_url: z.string().min(30),
  soc_id: z.string().trim().max(80).optional(),
});

export function createFilesRouter(): Router {
  const router = Router();
  router.use(requireDatabase);

  // POST /api/files/upload — Store SOC photo / handwriting / PDF in Private Object Storage
  router.post('/upload', requireAuthenticatedIfEnabled, async (req, res) => {
    const actor = resolveActor(req);
    if (actor.role === 'it_settings' || actor.role === 'executive') {
      return res.status(403).json({
        error: '403 Forbidden: บทบาทปัจจุบันไม่ได้รับอนุญาตให้อัปโหลดไฟล์บัตร SOC',
        code: 'RBAC_FORBIDDEN',
      });
    }

    const parsed = uploadFileSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'กรุณาแนบไฟล์ในรูปแบบ Data URL ที่ถูกต้อง' });
    }

    const match = parsed.data.data_url.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) {
      return res.status(400).json({ error: 'รูปแบบข้อมูลไฟล์ไม่ถูกต้อง (ต้องเป็น Data URL base64)' });
    }

    const mimeType = match[1].toLowerCase();
    if (!ALLOWED_FILE_MIMES.has(mimeType)) {
      return res.status(400).json({
        error: `ไม่รองรับชนิดไฟล์ ${mimeType} (รองรับเฉพาะ JPG, PNG, WebP, HEIC และ PDF)`,
      });
    }

    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > MAX_FILE_BYTES) {
      return res.status(413).json({ error: 'ขนาดไฟล์ต้องมากกว่า 0 และไม่เกิน 10 MB' });
    }

    const siteId = actor.siteId === 'ALL' ? 'MM-434' : actor.siteId;
    const stored = await storePrivateFile({ siteId, mimeType, buffer });

    const db = getDb();
    await db.insert(socFiles).values({
      fileId: stored.fileId,
      socId: parsed.data.soc_id ?? null,
      siteId,
      uploaderId: actor.id,
      mimeType,
      byteSize: stored.byteSize,
      sha256: stored.sha256,
      storageBackend: stored.storageBackend,
      storageKey: stored.storageKey,
    });

    const { exp, sig } = signFileDownloadToken(stored.fileId, actor.id, 300);
    const previewUrl =
      stored.storageBackend === 's3'
        ? await createS3PresignedDownloadUrl(stored.storageKey, 300)
        : `/api/files/${encodeURIComponent(stored.fileId)}?uid=${encodeURIComponent(actor.id)}&exp=${exp}&sig=${encodeURIComponent(sig)}`;

    return res.status(201).json({
      file_id: stored.fileId,
      mime_type: mimeType,
      byte_size: stored.byteSize,
      sha256: stored.sha256,
      storage_backend: stored.storageBackend,
      signed_url: previewUrl,
    });
  });

  // GET /api/files/:fileId/signed-url — Issue short-lived (60s) download URL after strict RBAC check
  router.get('/:fileId/signed-url', requireAuthenticatedIfEnabled, async (req, res) => {
    const actor = resolveActor(req);
    const db = getDb();
    const [file] = await db
      .select()
      .from(socFiles)
      .where(eq(socFiles.fileId, req.params.fileId))
      .limit(1);

    if (!file) return res.status(404).json({ error: 'ไม่พบไฟล์ที่ระบุ' });

    const access = assertFileAccess(actor, file);
    if (!access.allowed) {
      await recordSystemEvent(db, {
        actor: actor.id,
        event_type: 'rbac_403',
        soc_id: file.socId ?? undefined,
        error_code: '403_FILE_FORBIDDEN',
      });
      return res.status(403).json({ error: access.reason, code: 'RBAC_FORBIDDEN' });
    }

    if (file.storageBackend === 's3') {
      const url = await createS3PresignedDownloadUrl(file.storageKey, 60);
      return res.json({ file_id: file.fileId, signed_url: url, expires_in_sec: 60 });
    }

    const { exp, sig } = signFileDownloadToken(file.fileId, actor.id, 60);
    return res.json({
      file_id: file.fileId,
      signed_url: `/api/files/${encodeURIComponent(file.fileId)}?uid=${encodeURIComponent(actor.id)}&exp=${exp}&sig=${encodeURIComponent(sig)}`,
      expires_in_sec: 60,
    });
  });

  // GET /api/files/:fileId — Serve private binary via verified RBAC OR short-lived HMAC signature
  router.get('/:fileId', async (req, res) => {
    const db = getDb();
    const [file] = await db
      .select()
      .from(socFiles)
      .where(eq(socFiles.fileId, req.params.fileId))
      .limit(1);

    if (!file) return res.status(404).json({ error: 'ไม่พบไฟล์ที่ระบุ' });

    const uid = typeof req.query.uid === 'string' ? req.query.uid : '';
    const exp = Number(req.query.exp || 0);
    const sig = typeof req.query.sig === 'string' ? req.query.sig : '';

    const hasValidSignedToken =
      Boolean(uid && sig) && verifyFileDownloadToken(file.fileId, uid, exp, sig);

    if (!hasValidSignedToken) {
      const actor = resolveActor(req);
      if (isAuthRequired() && !actor.authenticated) {
        return res.status(401).json({
          error: 'กรุณาเข้าสู่ระบบหรือใช้ลิงก์ลงนามชั่วคราวก่อนเปิดไฟล์ (401 Unauthorized)',
          code: 'AUTH_REQUIRED',
        });
      }
      const access = assertFileAccess(actor, file);
      if (!access.allowed) {
        await recordSystemEvent(db, {
          actor: actor.id,
          event_type: 'rbac_403',
          soc_id: file.socId ?? undefined,
          error_code: '403_FILE_FORBIDDEN',
        });
        return res.status(403).json({ error: access.reason, code: 'RBAC_FORBIDDEN' });
      }
    }

    if (file.storageBackend === 's3') {
      const presigned = await createS3PresignedDownloadUrl(file.storageKey, 60);
      return res.redirect(302, presigned);
    }

    try {
      const binary = await readPrivateLocalFile(file.storageKey);
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader('Content-Disposition', `inline; filename="${file.fileId}"`);
      return res.send(binary);
    } catch {
      return res.status(404).json({ error: 'ไม่พบไฟล์ต้นฉบับในพื้นที่จัดเก็บส่วนตัว' });
    }
  });

  return wrapRouterAsync(router);
}
