import net from 'net';
import tls from 'tls';

export interface ParsedRedisUrl {
  host: string;
  port: number;
  username?: string;
  password?: string;
  db: number;
  useTls: boolean;
}

export function isRedisConfigured(): boolean {
  const url = (process.env.REDIS_URL || '').trim();
  return Boolean(url && (url.startsWith('redis://') || url.startsWith('rediss://')));
}

export function parseRedisUrl(rawUrl: string): ParsedRedisUrl {
  const parsed = new URL(rawUrl.trim());
  const useTls = parsed.protocol === 'rediss:';
  const port = parsed.port ? Number(parsed.port) : 6379;
  const dbPath = parsed.pathname.replace(/^\/+/, '');
  const db = dbPath && /^\d+$/.test(dbPath) ? Number(dbPath) : 0;
  return {
    host: parsed.hostname || '127.0.0.1',
    port: Number.isFinite(port) && port > 0 ? port : 6379,
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    db,
    useTls,
  };
}

/**
 * Encodes a Redis command array into RESP2 wire format.
 */
export function encodeRespCommand(args: Array<string | number>): string {
  let out = `*${args.length}\r\n`;
  for (const arg of args) {
    const str = String(arg);
    out += `$${Buffer.byteLength(str, 'utf8')}\r\n${str}\r\n`;
  }
  return out;
}

export type RespValue = string | number | null | RespValue[] | Error;

/**
 * Parses a single RESP2 frame from a Buffer.
 * Returns { value, bytesConsumed } or null if the buffer is incomplete.
 */
export function parseRespFrame(buf: Buffer, offset = 0): { value: RespValue; bytesConsumed: number } | null {
  if (offset >= buf.length) return null;
  const prefix = buf[offset];
  const crlfIdx = buf.indexOf('\r\n', offset + 1);
  if (crlfIdx === -1) return null;

  const line = buf.subarray(offset + 1, crlfIdx).toString('utf8');
  const nextPos = crlfIdx + 2;

  // Simple String (+)
  if (prefix === 0x2b) {
    return { value: line, bytesConsumed: nextPos - offset };
  }
  // Error (-)
  if (prefix === 0x2d) {
    return { value: new Error(line), bytesConsumed: nextPos - offset };
  }
  // Integer (:)
  if (prefix === 0x3a) {
    return { value: Number(line), bytesConsumed: nextPos - offset };
  }
  // Bulk String ($)
  if (prefix === 0x24) {
    const len = Number(line);
    if (len === -1) {
      return { value: null, bytesConsumed: nextPos - offset };
    }
    if (!Number.isFinite(len) || len < 0) {
      return { value: new Error('Invalid RESP bulk string length'), bytesConsumed: nextPos - offset };
    }
    const endOfPayload = nextPos + len;
    if (buf.length < endOfPayload + 2) return null;
    const str = buf.subarray(nextPos, endOfPayload).toString('utf8');
    return { value: str, bytesConsumed: endOfPayload + 2 - offset };
  }
  // Array (*)
  if (prefix === 0x2a) {
    const count = Number(line);
    if (count === -1) {
      return { value: null, bytesConsumed: nextPos - offset };
    }
    if (!Number.isFinite(count) || count < 0) {
      return { value: new Error('Invalid RESP array length'), bytesConsumed: nextPos - offset };
    }
    const items: RespValue[] = [];
    let cursor = nextPos;
    for (let i = 0; i < count; i++) {
      const child = parseRespFrame(buf, cursor);
      if (!child) return null;
      items.push(child.value);
      cursor += child.bytesConsumed;
    }
    return { value: items, bytesConsumed: cursor - offset };
  }

  return { value: new Error(`Unsupported RESP prefix byte: ${prefix}`), bytesConsumed: nextPos - offset };
}

/**
 * Lightweight, zero-dependency Redis RESP2 command runner over TCP/TLS.
 * Uses short-lived or persistent socket with automatic graceful fallback so
 * an unavailable Redis instance never blocks offshore SSHE API requests.
 */
async function sendRedisCommands(
  commands: Array<Array<string | number>>,
  timeoutMs = 2000
): Promise<RespValue[]> {
  if (!isRedisConfigured()) {
    throw new Error('REDIS_URL is not configured');
  }
  const cfg = parseRedisUrl(process.env.REDIS_URL!);

  const preamble: Array<Array<string | number>> = [];
  if (cfg.password) {
    if (cfg.username) preamble.push(['AUTH', cfg.username, cfg.password]);
    else preamble.push(['AUTH', cfg.password]);
  }
  if (cfg.db > 0) {
    preamble.push(['SELECT', cfg.db]);
  }
  const allCommands = [...preamble, ...commands];

  return new Promise<RespValue[]>((resolve, reject) => {
    const socket: net.Socket = cfg.useTls
      ? tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host })
      : net.createConnection({ host: cfg.host, port: cfg.port });

    let settled = false;
    let recvBuf = Buffer.alloc(0);
    const results: RespValue[] = [];

    const finish = (err: Error | null, values?: RespValue[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (err) reject(err);
      else resolve(values || []);
    };

    const timer = setTimeout(() => {
      finish(new Error(`Redis command timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    socket.on('error', (err) => finish(err));

    socket.on('connect', () => {
      const payload = allCommands.map(encodeRespCommand).join('');
      socket.write(payload);
    });

    socket.on('data', (chunk: Buffer) => {
      recvBuf = Buffer.concat([recvBuf, chunk]);
      while (results.length < allCommands.length) {
        const parsed = parseRespFrame(recvBuf, 0);
        if (!parsed) break;
        recvBuf = recvBuf.subarray(parsed.bytesConsumed);
        results.push(parsed.value);
      }
      if (results.length === allCommands.length) {
        const userResults = results.slice(preamble.length);
        const preambleErr = results.slice(0, preamble.length).find((r) => r instanceof Error);
        if (preambleErr instanceof Error) {
          finish(preambleErr);
          return;
        }
        finish(null, userResults);
      }
    });
  });
}

export async function checkRedisHealth(): Promise<{
  configured: boolean;
  connected: boolean;
  latency_ms?: number;
}> {
  if (!isRedisConfigured()) {
    return { configured: false, connected: false };
  }
  const startedAt = Date.now();
  try {
    const [pong] = await sendRedisCommands([['PING']], 1500);
    const ok = pong === 'PONG';
    return { configured: true, connected: ok, latency_ms: Date.now() - startedAt };
  } catch {
    return { configured: true, connected: false, latency_ms: Date.now() - startedAt };
  }
}

/**
 * Atomic fixed-window counter in Redis (INCR + EXPIRE on first hit).
 * Returns null when Redis is not configured or unreachable so caller can fall back cleanly.
 */
export async function redisRateLimitIncr(
  key: string,
  windowSec: number
): Promise<{ count: number; ttlSec: number } | null> {
  if (!isRedisConfigured()) return null;
  try {
    const [countVal, ttlVal] = await sendRedisCommands(
      [
        ['INCR', key],
        ['TTL', key],
      ],
      1000
    );
    if (typeof countVal !== 'number') return null;
    let ttlSec = typeof ttlVal === 'number' && ttlVal > 0 ? ttlVal : windowSec;
    if (countVal === 1 || (typeof ttlVal === 'number' && ttlVal < 0)) {
      await sendRedisCommands([['EXPIRE', key, windowSec]], 1000);
      ttlSec = windowSec;
    }
    return { count: countVal, ttlSec };
  } catch {
    return null;
  }
}

export async function redisGetJson<T>(key: string): Promise<T | null> {
  if (!isRedisConfigured()) return null;
  try {
    const [raw] = await sendRedisCommands([['GET', key]], 1000);
    if (typeof raw !== 'string' || !raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function redisSetJson(key: string, value: unknown, ttlSec: number): Promise<boolean> {
  if (!isRedisConfigured()) return false;
  try {
    const serialized = JSON.stringify(value);
    const [res] = await sendRedisCommands([['SET', key, serialized, 'EX', Math.max(1, Math.floor(ttlSec))]], 1000);
    return res === 'OK';
  } catch {
    return false;
  }
}

export async function redisDelKeys(keys: string[]): Promise<void> {
  if (!isRedisConfigured() || keys.length === 0) return;
  try {
    await sendRedisCommands([['DEL', ...keys]], 1000);
  } catch {
    // Graceful degradation
  }
}
