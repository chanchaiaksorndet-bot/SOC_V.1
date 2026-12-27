import dotenv from 'dotenv';
import { sql } from 'drizzle-orm';
import { closeDbPool, getDb, isDatabaseConfigured } from '../server/db/client.ts';
import {
  actionItems,
  reportPackages,
  socCards,
  socFiles,
  socRevisions,
} from '../server/db/schema.ts';
import { isEmailSendingEnabled } from '../server/integrations/email.ts';
import { computeServerReportHash } from '../server/lib/mappers.ts';
import { evaluateT06DrChecks } from '../server/lib/opsChecks.ts';

dotenv.config({ path: '.env.local' });
dotenv.config();

async function verifyDisasterRecovery() {
  if (!isDatabaseConfigured()) {
    console.error('T06 DR verification requires DATABASE_URL pointing to the restored staging database.');
    process.exit(1);
  }

  const db = getDb();

  const [cardsCnt, revsCnt, actsCnt, rptsCnt, filesRows, cardFileRefs, approvedReports] = await Promise.all([
    db.select({ c: sql<number>`count(*)::int` }).from(socCards),
    db.select({ c: sql<number>`count(*)::int` }).from(socRevisions),
    db.select({ c: sql<number>`count(*)::int` }).from(actionItems),
    db.select({ c: sql<number>`count(*)::int` }).from(reportPackages),
    db.select({ fileId: socFiles.fileId }).from(socFiles),
    db
      .select({ socId: socCards.socId, fileId: socCards.fileId })
      .from(socCards),
    db.select().from(reportPackages),
  ]);

  // Verify Phase 2 uploaded files (`FILE-YYMM-XXXXXXXX`) exist in soc_files
  const knownFileIds = new Set(filesRows.map((f) => f.fileId));
  let orphanFileRefs = 0;
  for (const row of cardFileRefs) {
    if (row.fileId && /^FILE-\d{4}-[0-9A-F]{8}$/.test(row.fileId) && !knownFileIds.has(row.fileId)) {
      orphanFileRefs++;
    }
  }

  // Verify Approved reports retain intact SHA-256 approval_hash
  let corruptedReportHashes = 0;
  for (const rpt of approvedReports) {
    if (rpt.status === 'Approved') {
      const expected = computeServerReportHash({
        cadence: rpt.cadence,
        period_label: rpt.periodLabel,
        included_soc_ids: rpt.includedSocIds,
        recipient_list: rpt.recipientList,
        summary_note: rpt.summaryNote,
        include_pdf_attachment: rpt.includePdfAttachment,
      });
      if (rpt.approvalHash !== expected) {
        corruptedReportHashes++;
      }
    }
  }

  const report = evaluateT06DrChecks({
    emailSendingEnabled: isEmailSendingEnabled(),
    orphanFileRefs,
    corruptedReportHashes,
    cardsCount: cardsCnt[0]?.c ?? 0,
    revisionsCount: revsCnt[0]?.c ?? 0,
    actionsCount: actsCnt[0]?.c ?? 0,
    reportsCount: rptsCnt[0]?.c ?? 0,
  });

  console.log('\n=== SMART SOC T06 Disaster Recovery Verification ===');
  console.log(JSON.stringify(report, null, 2));
  await closeDbPool();

  if (!report.passed_blueprint_t06) {
    process.exit(1);
  }
}

verifyDisasterRecovery().catch(async (err) => {
  console.error('T06 DR verification error:', err);
  await closeDbPool();
  process.exit(1);
});
