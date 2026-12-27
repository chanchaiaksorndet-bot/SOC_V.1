import dotenv from 'dotenv';
import { closeDbPool, isDatabaseConfigured } from './db/client.ts';
import { ensureDatabaseReady } from './db/migrate.ts';
import { startWorkerLoop, stopWorkerLoop } from './lib/jobs.ts';

dotenv.config({ path: '.env.local' });
dotenv.config();

async function main() {
  if (!isDatabaseConfigured()) {
    console.error('Standalone worker requires DATABASE_URL.');
    process.exit(1);
  }
  await ensureDatabaseReady();
  startWorkerLoop();

  const shutdown = async () => {
    console.log('Shutting down SMART SOC standalone worker...');
    stopWorkerLoop();
    await closeDbPool();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
}

main().catch(async (err) => {
  console.error('SMART SOC Worker failed to start:', err);
  await closeDbPool();
  process.exit(1);
});
