import { PgBoss } from 'pg-boss';
import { buildApiApp } from './app';
import { createDb } from './db/client';
import { initTelemetry, logger, shutdownTelemetry } from './telemetry';

async function main() {
  initTelemetry();
  const databaseUrl =
    process.env.DATABASE_URL ||
    'postgres://briefready_app:briefready_app_password@localhost:5432/briefready';
  const { client, db } = createDb(databaseUrl);
  const boss = new PgBoss(databaseUrl);
  await boss.start();
  const app = await buildApiApp({ db, boss });

  const port = Number(process.env.PORT || 4000);
  const host = process.env.HOST || '0.0.0.0';

  const close = async () => {
    await app.close();
    await boss.stop({ graceful: true });
    await client.end();
    await shutdownTelemetry();
    process.exit(0);
  };
  process.on('SIGINT', close);
  process.on('SIGTERM', close);

  await app.listen({ port, host });
  logger.info({ port, host }, 'BriefReady API listening');
}

main().catch((err) => {
  logger.error({ err }, 'API startup failed');
  process.exit(1);
});
