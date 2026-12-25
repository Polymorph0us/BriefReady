import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq } from 'drizzle-orm';
import { PgBoss } from 'pg-boss';
import postgres from 'postgres';
import { PIPELINE_VERSION_V1 } from '@briefready/contracts';
import { createDb, withOrgTx } from '../../../api/src/db/client';
import { runMigrations } from '../../../api/src/db/migrate';
import { analysisJobs, analysisRuns, claims, organisations, projects, sources } from '../../../api/src/db/schema';
import { DEFAULT_CATALOGUE_VERSION_ID, seedCatalogue } from '../../../api/src/db/seed';
import { enqueueAnalysisJob, ensureAnalysisQueues, startAnalysisWorker } from '../worker';

async function waitForCondition(
  check: () => Promise<boolean>,
  timeoutMs = 20_000,
  intervalMs = 250
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for worker condition`);
}

describe('3.1 Durable pg-boss background worker (real PostgreSQL)', () => {
  let container: StartedPostgreSqlContainer;
  let adminUrl = '';
  let appUrl = '';

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('briefready')
      .withUsername('briefready_admin')
      .withPassword('briefready_dev_password')
      .start();
    adminUrl = container.getConnectionUri();

    const initSql = fs.readFileSync(
      path.resolve(__dirname, '../../../../docker/postgres-init.sql'),
      'utf8'
    );
    const adminSql = postgres(adminUrl, { max: 1 });
    await adminSql.unsafe(initSql);
    await adminSql.end();

    await runMigrations(adminUrl);
    await seedCatalogue(adminUrl);

    const url = new URL(adminUrl);
    url.username = 'briefready_app';
    url.password = 'briefready_app_password';
    appUrl = url.toString();
  }, 90_000);

  afterAll(async () => {
    if (container) {
      await container.stop();
    }
  }, 30_000);

  async function seedOrgProjectSource(rawText: string) {
    const { client, db } = createDb(appUrl);
    try {
      const [org] = await db.insert(organisations).values({ name: 'Worker Test Org' }).returning();
      const created = await withOrgTx(db, org.id, async (tx) => {
        const [proj] = await tx
          .insert(projects)
          .values({ orgId: org.id, name: 'Test Project', templateHint: 'ecommerce' })
          .returning();
        const [src] = await tx
          .insert(sources)
          .values({
            orgId: org.id,
            projectId: proj.id,
            provenance: 'request',
            text: rawText,
          })
          .returning();
        return { proj, src };
      });
      return { orgId: org.id, projectId: created.proj.id, sourceId: created.src.id };
    } finally {
      await client.end();
    }
  }

  test('executes job durably, deduplicates by (sourceId, pipelineVersion), and persists ledger', async () => {
    const { orgId, projectId, sourceId } = await seedOrgProjectSource(
      'We need an online store with Stripe checkout and local delivery.'
    );
    const { client, db } = createDb(appUrl);
    const worker = await startAnalysisWorker({
      databaseUrl: appUrl,
      db,
      queueOptions: { pollingIntervalSeconds: 0.5 },
    });

    try {
      const jobId = crypto.randomUUID();
      const first = await enqueueAnalysisJob({
        boss: worker.boss,
        db,
        payload: {
          jobId,
          orgId,
          projectId,
          sourceId,
          pipelineVersion: PIPELINE_VERSION_V1,
          jobType: 'analyze_source',
          inputRefs: { catalogueVersionId: DEFAULT_CATALOGUE_VERSION_ID, vagueTermFilter: 'ecommerce' },
          createdAt: new Date().toISOString(),
          metadata: {},
          idempotencyKey: `${sourceId}:${PIPELINE_VERSION_V1}`,
        },
      });
      expect(first.deduplicated).toBe(false);

      // Duplicate enqueue for same (sourceId, pipelineVersion) must deduplicate
      const dup = await enqueueAnalysisJob({
        boss: worker.boss,
        db,
        payload: {
          jobId: crypto.randomUUID(),
          orgId,
          projectId,
          sourceId,
          pipelineVersion: PIPELINE_VERSION_V1,
          jobType: 'analyze_source',
          inputRefs: { catalogueVersionId: DEFAULT_CATALOGUE_VERSION_ID, vagueTermFilter: 'ecommerce' },
          createdAt: new Date().toISOString(),
          metadata: {},
          idempotencyKey: `${sourceId}:${PIPELINE_VERSION_V1}`,
        },
      });
      expect(dup.deduplicated).toBe(true);
      expect(dup.jobId).toBe(first.jobId);

      await waitForCondition(async () => {
        return withOrgTx(db, orgId, async (tx) => {
          const rows = await tx.select().from(analysisJobs).where(eq(analysisJobs.id, first.jobId));
          return rows[0]?.state === 'COMPLETED';
        });
      });

      const persisted = await withOrgTx(db, orgId, async (tx) => {
        const runs = await tx.select().from(analysisRuns).where(eq(analysisRuns.sourceId, sourceId));
        const claimRows = await tx.select().from(claims).where(eq(claims.projectId, projectId));
        return { runs, claimRows };
      });
      expect(persisted.runs).toHaveLength(1);
      expect(persisted.claimRows.length).toBeGreaterThan(0);
    } finally {
      await worker.stop();
      await client.end();
    }
  }, 45_000);

  test('retries bounded failures and moves exhausted job to DEAD_LETTER', async () => {
    const { orgId, projectId, sourceId } = await seedOrgProjectSource(
      'We need a SaaS dashboard with login.'
    );
    const { client, db } = createDb(appUrl);
    const worker = await startAnalysisWorker({
      databaseUrl: appUrl,
      db,
      queueOptions: { pollingIntervalSeconds: 0.5, retryLimit: 1, retryDelay: 0, retryBackoff: false },
      runAnalysis: async () => {
        throw new Error('Simulated provider failure');
      },
    });

    try {
      const jobId = crypto.randomUUID();
      await enqueueAnalysisJob({
        boss: worker.boss,
        db,
        payload: {
          jobId,
          orgId,
          projectId,
          sourceId,
          pipelineVersion: 'p3-v1-retry-test',
          jobType: 'analyze_source',
          inputRefs: { catalogueVersionId: DEFAULT_CATALOGUE_VERSION_ID, vagueTermFilter: 'saas' },
          createdAt: new Date().toISOString(),
          metadata: {},
          idempotencyKey: `retry-${sourceId}`,
        },
      });

      await waitForCondition(async () => {
        return withOrgTx(db, orgId, async (tx) => {
          const rows = await tx.select().from(analysisJobs).where(eq(analysisJobs.id, jobId));
          return rows[0]?.state === 'DEAD_LETTER';
        });
      }, 25_000);

      const finalJob = await withOrgTx(db, orgId, async (tx) => {
        const rows = await tx.select().from(analysisJobs).where(eq(analysisJobs.id, jobId));
        return rows[0];
      });
      expect(finalJob?.state).toBe('DEAD_LETTER');
      expect(finalJob?.attempt).toBe(2); // initial + 1 retry
    } finally {
      await worker.stop();
      await client.end();
    }
  }, 45_000);

  test('restarting worker does not lose queued jobs', async () => {
    const { orgId, projectId, sourceId } = await seedOrgProjectSource(
      'We need a marketing landing page with contact form.'
    );
    const { client, db } = createDb(appUrl);
    const producer = new PgBoss(appUrl);
    await producer.start();
    await ensureAnalysisQueues(producer, { pollingIntervalSeconds: 0.5 });

    const jobId = crypto.randomUUID();
    await enqueueAnalysisJob({
      boss: producer,
      db,
      payload: {
        jobId,
        orgId,
        projectId,
        sourceId,
        pipelineVersion: 'p3-v1-restart-test',
        jobType: 'analyze_source',
        inputRefs: { catalogueVersionId: DEFAULT_CATALOGUE_VERSION_ID, vagueTermFilter: 'marketing' },
        createdAt: new Date().toISOString(),
        metadata: {},
        idempotencyKey: `restart-${sourceId}`,
      },
    });
    // Stop producer before worker starts (simulates queued job surviving restart)
    await producer.stop();

    const worker = await startAnalysisWorker({
      databaseUrl: appUrl,
      db,
      queueOptions: { pollingIntervalSeconds: 0.5 },
    });

    try {
      await waitForCondition(async () => {
        return withOrgTx(db, orgId, async (tx) => {
          const rows = await tx.select().from(analysisJobs).where(eq(analysisJobs.id, jobId));
          return rows[0]?.state === 'COMPLETED';
        });
      });
    } finally {
      await worker.stop();
      await client.end();
    }
  }, 45_000);
});
