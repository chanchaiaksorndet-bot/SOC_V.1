import crypto from 'crypto';
import type { DbActionItem, DbReportPackage, DbSocCard } from '../db/schema.ts';

export function isEmailProviderConfigured(): boolean {
  return Boolean((process.env.RESEND_API_KEY || '').trim() && (process.env.EMAIL_FROM || '').trim());
}

/**
 * Blueprint Page 8 (T06 DR Safety Guard):
 * Email sending requires explicit opt-in via EMAIL_SENDING_ENABLED=true so
 * restoring production backups into Staging NEVER sends duplicate emails.
 */
export function isEmailSendingEnabled(): boolean {
  return process.env.EMAIL_SENDING_ENABLED === 'true';
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Renders a formal, email-safe and print-ready Offshore SSHE Report HTML document.
 */
export function renderReportHtml(
  report: Pick<
    DbReportPackage,
    'reportId' | 'cadence' | 'siteId' | 'periodLabel' | 'reportVersion' | 'summaryNote' | 'approvalHash' | 'approvedBy' | 'approvedAt' | 'recipientList'
  >,
  cards: Array<Pick<DbSocCard, 'socId' | 'reportDate' | 'shift' | 'locationId' | 'category' | 'severity' | 'approvedEn' | 'translationDraft' | 'immediateActionEn'>>,
  actions: Array<Pick<DbActionItem, 'actionId' | 'socId' | 'description' | 'owner' | 'dueDate' | 'status'>>
): string {
  const cardRows = cards
    .map(
      (c) => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;font-family:monospace;font-weight:600;white-space:nowrap;">${escapeHtml(c.socId)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;white-space:nowrap;">${escapeHtml(c.reportDate)} · ${escapeHtml(c.shift)}<br/><span style="color:#64748B;font-size:11px;">${escapeHtml(c.locationId)}</span></td>
        <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;white-space:nowrap;">${escapeHtml(c.category || '—')}<br/><strong style="color:${c.severity === 'Critical' || c.severity === 'High' ? '#B91C1C' : '#334155'};">${escapeHtml(c.severity || 'Medium')}</strong></td>
        <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;line-height:1.5;">${escapeHtml(c.approvedEn || c.translationDraft)}</td>
      </tr>`
    )
    .join('\n');

  const openActions = actions.filter((a) => a.status !== 'Closed');
  const actionSection =
    openActions.length > 0
      ? `
      <h2 style="margin:24px 0 8px;font-size:14px;color:#0F2942;">Open Follow-up Actions (${openActions.length})</h2>
      <table style="width:100%;border-collapse:collapse;font-size:12px;">
        <thead>
          <tr style="background:#F8FAFC;text-align:left;color:#475569;">
            <th style="padding:8px 10px;border-bottom:1px solid #CBD5E1;">Action / SOC</th>
            <th style="padding:8px 10px;border-bottom:1px solid #CBD5E1;">Description</th>
            <th style="padding:8px 10px;border-bottom:1px solid #CBD5E1;">Owner</th>
            <th style="padding:8px 10px;border-bottom:1px solid #CBD5E1;">Due / Status</th>
          </tr>
        </thead>
        <tbody>
          ${openActions
            .map(
              (a) => `
          <tr>
            <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;font-family:monospace;white-space:nowrap;">${escapeHtml(a.actionId)}<br/><span style="color:#64748B;">${escapeHtml(a.socId)}</span></td>
            <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;">${escapeHtml(a.description)}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;white-space:nowrap;">${escapeHtml(a.owner)}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;font-family:monospace;white-space:nowrap;">${escapeHtml(a.dueDate)} · ${escapeHtml(a.status)}</td>
          </tr>`
            )
            .join('\n')}
        </tbody>
      </table>`
      : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>SMART SOC ${escapeHtml(report.cadence)} Report — ${escapeHtml(report.reportId)}</title>
</head>
<body style="margin:0;padding:24px;background:#F6F8FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0F172A;">
  <div style="max-width:840px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:8px;overflow:hidden;">
    <div style="background:#0F2942;color:#FFFFFF;padding:18px 24px;">
      <div style="font-size:12px;letter-spacing:0.06em;color:#F59E0B;font-weight:700;">OFFSHORE SSHE — SMART SOC CARD REPORT</div>
      <h1 style="margin:6px 0 4px;font-size:20px;">${escapeHtml(report.cadence)} Safety Observation Report (${escapeHtml(report.reportId)} · v${report.reportVersion})</h1>
      <div style="font-size:12px;color:#CBD5E1;">Site: ${escapeHtml(report.siteId)} · Period: ${escapeHtml(report.periodLabel)}</div>
    </div>

    <div style="padding:20px 24px;">
      <p style="margin:0 0 16px;font-size:13px;line-height:1.6;color:#334155;">${escapeHtml(report.summaryNote || 'Approved SSHE Safety Observation summary.')}</p>

      <h2 style="margin:0 0 8px;font-size:14px;color:#0F2942;">Approved Observations (${cards.length})</h2>
      <table style="width:100%;border-collapse:collapse;font-size:12px;">
        <thead>
          <tr style="background:#F8FAFC;text-align:left;color:#475569;">
            <th style="padding:8px 10px;border-bottom:1px solid #CBD5E1;">SOC ID</th>
            <th style="padding:8px 10px;border-bottom:1px solid #CBD5E1;">Date / Area</th>
            <th style="padding:8px 10px;border-bottom:1px solid #CBD5E1;">Category / Risk</th>
            <th style="padding:8px 10px;border-bottom:1px solid #CBD5E1;">Approved English Observation</th>
          </tr>
        </thead>
        <tbody>
          ${cardRows}
        </tbody>
      </table>

      ${actionSection}

      <div style="margin-top:24px;padding-top:14px;border-top:1px solid #E2E8F0;font-size:11px;color:#64748B;">
        <div><strong>Approval Gate:</strong> ${escapeHtml(report.approvedBy || 'Pending Approval')} ${report.approvedAt ? `(${report.approvedAt.toISOString()})` : ''}</div>
        <div style="font-family:monospace;margin-top:4px;">Fingerprint: ${escapeHtml(report.approvalHash || 'UNAPPROVED')} · Recipients: ${report.recipientList.length}</div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

export interface EmailDispatchResult {
  provider_id: string;
  provider_status: 'accepted_by_provider' | 'staged_disabled';
  mode: 'resend' | 'staged_disabled';
}

export async function sendApprovedReportEmail(params: {
  report: DbReportPackage;
  html: string;
}): Promise<EmailDispatchResult> {
  // Blueprint Page 8 (T06): Prevent accidental external email dispatch in staging/DR unless explicitly enabled
  if (!isEmailSendingEnabled() || !isEmailProviderConfigured()) {
    return {
      provider_id: `STAGED-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      provider_status: 'staged_disabled',
      mode: 'staged_disabled',
    };
  }

  const subject = `[SMART SOC ${params.report.cadence}] ${params.report.siteId} — ${params.report.periodLabel} (${params.report.reportId} v${params.report.reportVersion})`;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `${params.report.reportId}-v${params.report.reportVersion}-${params.report.approvalHash || 'na'}`,
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM!.trim(),
      to: params.report.recipientList,
      subject,
      html: params.html,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Email provider rejected dispatch (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as { id?: string };
  return {
    provider_id: data.id || `RESEND-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    // Blueprint Page 6: Separate "accepted_by_provider" from "delivered_confirmed" (updated via webhook)
    provider_status: 'accepted_by_provider',
    mode: 'resend',
  };
}

/**
 * Maps provider webhook event types to SMART SOC delivery statuses (Blueprint Page 6).
 */
export function mapEmailWebhookStatus(
  eventType: string
): 'delivered_confirmed' | 'bounced' | 'complained' | 'accepted_by_provider' | null {
  const normalized = eventType.trim().toLowerCase();
  if (normalized === 'email.delivered' || normalized === 'delivered') return 'delivered_confirmed';
  if (normalized === 'email.bounced' || normalized === 'bounced' || normalized === 'hard_bounce') return 'bounced';
  if (normalized === 'email.complained' || normalized === 'complained') return 'complained';
  if (normalized === 'email.sent' || normalized === 'email.delivery_delayed') return 'accepted_by_provider';
  return null;
}
