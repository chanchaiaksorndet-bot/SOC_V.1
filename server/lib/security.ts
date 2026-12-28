import crypto from 'crypto';
import { redisRateLimitIncr } from './redis.ts';

/**
 * Prevents spreadsheet formula injection (CSV/Google Sheets injection) when writing
 * untrusted user text into cells. Any cell starting with =, +, -, @, tab, or CR
 * is prefixed with a single quote so spreadsheet engines treat it strictly as literal text.
 */
const FORMULA_INJECTION_PREFIX = /^[=+\-@\t\r]/;

export function sanitizeSheetCell(value: string | number): string | number {
  if (typeof value === 'number') return value;
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (FORMULA_INJECTION_PREFIX.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

/**
 * Masks email addresses before recording into non-PII telemetry (`system_events`).
 * Example: "somchai@rig-alpha.offshore.local" -> "so***@rig-alpha.offshore.local"
 * Non-email actor IDs (e.g. "usr-crew-01", "system/worker") pass through unchanged.
 */
export function maskActorForAudit(actor: string): string {
  const cleaned = actor.trim();
  if (!cleaned.includes('@')) return cleaned.slice(0, 80);
  const [local, domain] = cleaned.split('@');
  if (!local || !domain) {
    const hash = crypto.createHash('sha256').update(cleaned).digest('hex').slice(0, 10);
    return `redacted-${hash}`;
  }
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`.slice(0, 120);
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSec: number;
  remaining: number;
  limit: number;
  backend: 'redis' | 'memory';
}

/**
 * Bounded in-memory sliding-window rate limiter with automatic stale-key pruning
 * and optional Redis backing for multi-replica Railway deployments.
 */
export class DistributedRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly namespace: string;
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly maxBuckets: number;

  constructor(params: {
    namespace: string;
    maxRequests: number;
    windowMs: number;
    maxBuckets?: number;
  }) {
    this.namespace = params.namespace;
    this.maxRequests = Math.max(1, params.maxRequests);
    this.windowMs = Math.max(1000, params.windowMs);
    this.maxBuckets = Math.max(100, params.maxBuckets ?? 2000);
  }

  private prune(cutoff: number): void {
    for (const [k, timestamps] of this.buckets.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) this.buckets.delete(k);
      else this.buckets.set(k, fresh);
    }
    // Hard cap to prevent unbounded memory growth under distributed flood
    while (this.buckets.size > this.maxBuckets) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }

  checkSync(clientKey: string): RateLimitResult {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    const timestamps = (this.buckets.get(clientKey) || []).filter((t) => t > cutoff);

    if (timestamps.length >= this.maxRequests) {
      const oldest = timestamps[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      this.buckets.set(clientKey, timestamps);
      return {
        allowed: false,
        retryAfterSec,
        remaining: 0,
        limit: this.maxRequests,
        backend: 'memory',
      };
    }

    timestamps.push(now);
    this.buckets.set(clientKey, timestamps);

    if (this.buckets.size > this.maxBuckets / 2) {
      this.prune(cutoff);
    }

    return {
      allowed: true,
      retryAfterSec: 0,
      remaining: Math.max(0, this.maxRequests - timestamps.length),
      limit: this.maxRequests,
      backend: 'memory',
    };
  }

  async check(clientKey: string): Promise<RateLimitResult> {
    const windowSec = Math.max(1, Math.ceil(this.windowMs / 1000));
    const redisKey = `rl:${this.namespace}:${clientKey}`;
    const redisHit = await redisRateLimitIncr(redisKey, windowSec);
    if (redisHit) {
      const allowed = redisHit.count <= this.maxRequests;
      return {
        allowed,
        retryAfterSec: allowed ? 0 : Math.max(1, redisHit.ttlSec),
        remaining: Math.max(0, this.maxRequests - redisHit.count),
        limit: this.maxRequests,
        backend: 'redis',
      };
    }
    return this.checkSync(clientKey);
  }

  size(): number {
    return this.buckets.size;
  }
}
