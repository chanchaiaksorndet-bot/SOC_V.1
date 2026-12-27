import zlib from 'zlib';
import type { NextFunction, Request, Response } from 'express';

const COMPRESSIBLE_CONTENT_TYPE =
  /^(application\/json|text\/|application\/javascript|image\/svg\+xml)/i;

/**
 * Lightweight zero-dependency gzip middleware using Node's built-in zlib.
 * Compresses JSON/HTML/JS/CSS responses >= minBytes when the client accepts gzip.
 */
export function gzipCompressionMiddleware(minBytes = 1024) {
  return (req: Request, res: Response, next: NextFunction) => {
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (req.method === 'HEAD' || !/\bgzip\b/i.test(acceptEncoding)) {
      return next();
    }

    const originalSend = res.send.bind(res);
    res.send = ((body?: unknown): Response => {
      // Skip if already encoded, error-free empty, or non-compressible
      if (
        body === undefined ||
        body === null ||
        res.headersSent ||
        res.statusCode === 204 ||
        res.statusCode === 304 ||
        res.getHeader('Content-Encoding')
      ) {
        return originalSend(body as Parameters<Response['send']>[0]);
      }

      const contentType = String(res.getHeader('Content-Type') || '');
      let rawBuffer: Buffer | null = null;
      if (Buffer.isBuffer(body)) {
        rawBuffer = body;
      } else if (typeof body === 'string') {
        rawBuffer = Buffer.from(body, 'utf8');
      } else if (typeof body === 'object') {
        if (!contentType) res.setHeader('Content-Type', 'application/json; charset=utf-8');
        rawBuffer = Buffer.from(JSON.stringify(body), 'utf8');
      }

      const effectiveType = String(res.getHeader('Content-Type') || '');
      if (
        !rawBuffer ||
        rawBuffer.byteLength < minBytes ||
        /^text\/event-stream/i.test(effectiveType) ||
        !COMPRESSIBLE_CONTENT_TYPE.test(effectiveType)
      ) {
        return originalSend(body as Parameters<Response['send']>[0]);
      }

      try {
        const compressed = zlib.gzipSync(rawBuffer, { level: zlib.constants.Z_BEST_SPEED });
        if (compressed.byteLength >= rawBuffer.byteLength) {
          return originalSend(body as Parameters<Response['send']>[0]);
        }
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Content-Length', String(compressed.byteLength));
        res.vary('Accept-Encoding');
        return originalSend(compressed);
      } catch {
        return originalSend(body as Parameters<Response['send']>[0]);
      }
    }) as Response['send'];

    return next();
  };
}
