import crypto from 'crypto';
import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, requireDatabase } from '../db/client.ts';
import { reportPackages } from '../db/schema.ts';
import { mapEmailWebhookStatus } from '../integrations/email.ts';
import { recordSystemEvent } from '../lib/mappers.ts';
import { wrapRouterAsync } from '../middleware/errorHandler.ts';

const emailWebhookSchema = z.object({
  type: z.string().min(1),
  data: z
    .object({
      email_id: z.string().optional(),
      provider_id: z.string().optional(),
    })
    .optional(),
  provider_id: z.string().optional(),
});

export function isValidWebhookSecret(provided: string): boolean {
  const expected = (process.env.EMAIL_WEBHOOK_SECRET || '').trim();
  if (!expected) {
    // Fail-closed in production so unconfigured secrets never allow spoofed delivery webhooks
    return process.env.NODE_ENV !== 'production';
  }
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createWebhooksRouter(): Router {
  const router = Router();
  router.use(requireDatabase);

  // POST /api/webhooks/email — Updates report delivery status (accepted_by_provider -> delivered_confirmed / bounced)
  router.post('/email', async (req, res) => {
    const providedSecret = String(req.headers['x-webhook-secret'] || '').trim();
    if (!isValidWebhookSecret(providedSecret)) {
      return res.status(401).json({ error: 'Invalid webhook secret', code: 'WEBHOOK_UNAUTHORIZED' });
    }

    const parsed = emailWebhookSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid webhook payload' });
    }

    const providerId =
      parsed.data.data?.email_id || parsed.data.data?.provider_id || parsed.data.provider_id;
    const mappedStatus = mapEmailWebhookStatus(parsed.data.type);

    if (!providerId || !mappedStatus) {
      return res.status(200).json({ ok: true, ignored: true });
    }

    const db = getDb();
    const [updated] = await db
      .update(reportPackages)
      .set({
        providerStatus: mappedStatus,
        updatedAt: new Date(),
      })
      .where(eq(reportPackages.providerId, providerId))
      .returning({ reportId: reportPackages.reportId, providerStatus: reportPackages.providerStatus });

    await recordSystemEvent(db, {
      actor: 'webhook/email',
      event_type: 'report_send',
      error_code: mappedStatus === 'bounced' || mappedStatus === 'complained' ? `EMAIL_${mappedStatus.toUpperCase()}` : undefined,
    });

    return res.json({
      ok: true,
      matched: Boolean(updated),
      report_id: updated?.reportId ?? null,
      provider_status: updated?.providerStatus ?? mappedStatus,
    });
  });

  return wrapRouterAsync(router);
}
