import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const PRIVATE_LOCAL_DIR = path.resolve(process.cwd(), process.env.PRIVATE_UPLOAD_DIR || '.private_storage');

let s3ClientInstance: S3Client | null = null;

export function isS3Configured(): boolean {
  return Boolean(
    process.env.S3_BUCKET?.trim() &&
      process.env.S3_ACCESS_KEY_ID?.trim() &&
      process.env.S3_SECRET_ACCESS_KEY?.trim()
  );
}

export function getStorageBackendName(): 's3' | 'local_private' {
  return isS3Configured() ? 's3' : 'local_private';
}

function getS3Client(): S3Client {
  if (!s3ClientInstance) {
    s3ClientInstance = new S3Client({
      region: process.env.S3_REGION?.trim() || 'auto',
      endpoint: process.env.S3_ENDPOINT?.trim() || undefined,
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID!.trim(),
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!.trim(),
      },
    });
  }
  return s3ClientInstance;
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'application/pdf': 'pdf',
};

export interface StoredObjectResult {
  fileId: string;
  storageBackend: 's3' | 'local_private';
  storageKey: string;
  byteSize: number;
  sha256: string;
}

/**
 * Persists a private SOC attachment (photo/handwriting/PDF) to S3-compatible bucket
 * (Railway Bucket / Cloudflare R2 / AWS S3) or private local disk outside public/.
 */
export async function storePrivateFile(params: {
  siteId: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<StoredObjectResult> {
  const ext = MIME_TO_EXT[params.mimeType] || 'bin';
  const yymm = new Date().toISOString().slice(2, 7).replace('-', '');
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  const fileId = `FILE-${yymm}-${rand}`;
  const safeSite = params.siteId.replace(/[^A-Za-z0-9_-]/g, '_');
  const storageKey = `${safeSite}/${yymm}/${fileId}.${ext}`;
  const sha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');

  if (isS3Configured()) {
    await getS3Client().send(
      new PutObjectCommand({
        Bucket: process.env.S3_BUCKET!.trim(),
        Key: storageKey,
        Body: params.buffer,
        ContentType: params.mimeType,
        Metadata: {
          file_id: fileId,
          site_id: safeSite,
          sha256,
        },
      })
    );
    return {
      fileId,
      storageBackend: 's3',
      storageKey,
      byteSize: params.buffer.length,
      sha256,
    };
  }

  // Private local disk fallback (strictly outside public/ & dist/)
  const fullPath = path.resolve(PRIVATE_LOCAL_DIR, storageKey);
  if (!fullPath.startsWith(PRIVATE_LOCAL_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, params.buffer, { mode: 0o600 });

  return {
    fileId,
    storageBackend: 'local_private',
    storageKey,
    byteSize: params.buffer.length,
    sha256,
  };
}

export async function createS3PresignedDownloadUrl(storageKey: string, ttlSec = 60): Promise<string> {
  return getSignedUrl(
    getS3Client(),
    new GetObjectCommand({
      Bucket: process.env.S3_BUCKET!.trim(),
      Key: storageKey,
    }),
    { expiresIn: ttlSec }
  );
}

export async function readPrivateLocalFile(storageKey: string): Promise<Buffer> {
  const fullPath = path.resolve(PRIVATE_LOCAL_DIR, storageKey);
  if (!fullPath.startsWith(PRIVATE_LOCAL_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
  return fs.readFile(fullPath);
}

export async function readPrivateFileBuffer(
  storageBackend: string,
  storageKey: string
): Promise<Buffer> {
  if (storageBackend === 's3') {
    const resp = await getS3Client().send(
      new GetObjectCommand({
        Bucket: process.env.S3_BUCKET!.trim(),
        Key: storageKey,
      })
    );
    if (!resp.Body) throw new Error('S3 object body is empty');
    const bytes = await resp.Body.transformToByteArray();
    return Buffer.from(bytes);
  }
  return readPrivateLocalFile(storageKey);
}
