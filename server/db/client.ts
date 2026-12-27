import type { NextFunction, Request, Response } from 'express';
import { Pool } from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from './schema.ts';

let poolInstance: Pool | null = null;
let dbInstance: NodePgDatabase<typeof schema> | null = null;

export function isDatabaseConfigured(): boolean {
  const url = (process.env.DATABASE_URL || '').trim();
  return Boolean(url && url !== 'postgresql://user:password@host:5432/smart_soc');
}

export function getPool(): Pool {
  if (!isDatabaseConfigured()) {
    throw new Error('DATABASE_URL is not configured in server environment.');
  }
  if (!poolInstance) {
    const connectionString = process.env.DATABASE_URL!.trim();
    const isPrivateHost =
      connectionString.includes('localhost') ||
      connectionString.includes('127.0.0.1') ||
      connectionString.includes('.railway.internal');
    const useSsl =
      process.env.PGSSLMODE === 'require' ||
      (process.env.NODE_ENV === 'production' && !isPrivateHost);

    poolInstance = new Pool({
      connectionString,
      max: Number(process.env.DB_POOL_MAX || 20),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      ssl: useSsl ? { rejectUnauthorized: false } : undefined,
    });
  }
  return poolInstance;
}

export function getDb(): NodePgDatabase<typeof schema> {
  if (!dbInstance) {
    dbInstance = drizzle(getPool(), { schema });
  }
  return dbInstance;
}

export async function checkDbHealth(): Promise<{ configured: boolean; connected: boolean; latency_ms?: number }> {
  if (!isDatabaseConfigured()) {
    return { configured: false, connected: false };
  }
  const startedAt = Date.now();
  try {
    await getPool().query('SELECT 1');
    return { configured: true, connected: true, latency_ms: Date.now() - startedAt };
  } catch {
    return { configured: true, connected: false, latency_ms: Date.now() - startedAt };
  }
}

export function requireDatabase(_req: Request, res: Response, next: NextFunction) {
  if (!isDatabaseConfigured()) {
    return res.status(503).json({
      error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล PostgreSQL (DATABASE_URL) บนเซิร์ฟเวอร์',
      code: 'DATABASE_NOT_CONFIGURED',
    });
  }
  return next();
}

export async function closeDbPool(): Promise<void> {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
    dbInstance = null;
  }
}
