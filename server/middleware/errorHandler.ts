import type { NextFunction, Request, RequestHandler, Response, Router } from 'express';

/**
 * Wraps an async Express 4 route handler so rejected promises are always forwarded
 * to Express's global error middleware instead of causing unhandledRejection crashes.
 */
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => unknown | Promise<unknown>
): RequestHandler {
  return (req, res, next) => {
    try {
      const maybePromise = fn(req, res, next);
      if (maybePromise && typeof (maybePromise as Promise<unknown>).catch === 'function') {
        (maybePromise as Promise<unknown>).catch(next);
      }
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Patches all route handlers registered on an Express 4 Router to automatically catch
 * async rejections and delegate them to next(err).
 */
export function wrapRouterAsync(router: Router): Router {
  const stack = (router as unknown as { stack?: Array<{ route?: { stack: Array<{ handle: RequestHandler }> } }> }).stack;
  if (!Array.isArray(stack)) return router;

  for (const layer of stack) {
    if (!layer.route || !Array.isArray(layer.route.stack)) continue;
    for (const routeLayer of layer.route.stack) {
      const original = routeLayer.handle;
      // Only wrap standard 2-3 arg handlers (skip 4-arg error handlers)
      if (typeof original === 'function' && original.length < 4) {
        routeLayer.handle = asyncHandler(original);
      }
    }
  }
  return router;
}

interface MappedHttpError {
  status: number;
  code: string;
  error: string;
}

export function mapErrorToHttpResponse(err: unknown): MappedHttpError {
  if (!err || typeof err !== 'object') {
    return { status: 500, code: 'INTERNAL_SERVER_ERROR', error: 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์' };
  }

  const e = err as {
    status?: number;
    statusCode?: number;
    type?: string;
    code?: string;
    message?: string;
  };

  if (e.type === 'entity.too.large' || e.status === 413) {
    return {
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
      error: 'ขนาดข้อมูลหรือไฟล์แนบใหญ่เกินกำหนด (สูงสุด 12 MB)',
    };
  }

  if (e.type === 'entity.parse.failed' || (err instanceof SyntaxError && e.status === 400)) {
    return {
      status: 400,
      code: 'INVALID_JSON',
      error: 'รูปแบบ JSON ในคำขอไม่ถูกต้อง',
    };
  }

  // PostgreSQL error codes (never expose raw SQL/schema details to clients)
  if (e.code === '23503') {
    return {
      status: 400,
      code: 'INVALID_REFERENCE',
      error: 'ไม่พบข้อมูลอ้างอิงที่ระบุ (เช่น location_id หรือ soc_id ไม่ถูกต้อง)',
    };
  }
  if (e.code === '23505') {
    return {
      status: 409,
      code: 'DUPLICATE_CONFLICT',
      error: 'ข้อมูลซ้ำกับรายการที่มีอยู่ในระบบแล้ว',
    };
  }
  if (e.code === '22P02') {
    return {
      status: 400,
      code: 'INVALID_INPUT_SYNTAX',
      error: 'รูปแบบข้อมูลที่ส่งมาไม่ถูกต้อง',
    };
  }

  return {
    status: 500,
    code: 'INTERNAL_SERVER_ERROR',
    error: 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์ กรุณาลองใหม่อีกครั้ง',
  };
}

export function globalErrorMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const mapped = mapErrorToHttpResponse(err);
  const errCode = (err as { code?: string } | null)?.code;

  // Structured non-PII error log (never log request body, tokens, or observation text)
  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      service: 'smart-soc-platform',
      event: 'unhandled_route_error',
      method: req.method,
      path: req.path,
      status: mapped.status,
      code: mapped.code,
      pg_code: typeof errCode === 'string' ? errCode : undefined,
    })
  );

  if (res.headersSent) return;
  res.status(mapped.status).json({
    error: mapped.error,
    code: mapped.code,
  });
}
