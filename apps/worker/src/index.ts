import { createDb } from '../../api/src/db/client';
import { startAnalysisWorker, workerLogger } from './worker';

export * from './worker';

async function main() {
  const databaseUrl =
    process.env.DATABASE_URL ||
    'postgres://briefready_app:briefready_app_password@localhost:5432/briefready';
  const { client, db } = createDb(databaseUrl);

  const { stop } = await startAnalysisWorker({ databaseUrl, db });
  workerLogger.info('BriefReady pg-boss worker started');

  const shutdown = async () => {
    await stop();
    await client.end();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (require.main === module) {
  main().catch((err) => {
    workerLogger.error({ err }, 'Worker startup failed');
    process.exit(1);
  });
}
