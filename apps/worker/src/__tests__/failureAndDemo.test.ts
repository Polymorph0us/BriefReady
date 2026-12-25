import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq } from 'drizzle-orm';
import postgres from 'postgres';
import { PIPELINE_VERSION_V1 } from '@briefready/contracts';
import { createDb, withOrgTx } from '../../../api/src/db/client';
import { runMigrations } from '../../../api/src/db/migrate';
import {
  analysisJobs,
  analysisRuns,
  claims,
  organisations,
  projects,
  segments,
  sources,
} from '../../../api/src/db/schema';
import { DEFAULT_CATALOGUE_VERSION_ID, seedCatalogue } from '../../../api/src/db/seed';
import { enqueueAnalysisJob, startAnalysisWorker } from '../worker';

async function waitForCondition(
  check: () => Promise<boolean>,
  timeoutMs = 25_000,
  intervalMs = 250
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out after ${timeoutMs}ms`);
}

describe('3.12 Background Failure, Kill/Restart Recovery, & Gate 3 Demo', () => {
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

  async function seedSource(rawText: string) {
    const { client, db } = createDb(appUrl);
    try {
      const [org] = await db.insert(organisations).values({ name: 'Failure Demo Org' }).returning();
      const created = await withOrgTx(db, org.id, async (tx) => {
        const [proj] = await tx
          .insert(projects)
          .values({ orgId: org.id, name: 'Gate 3 Demo Project', templateHint: 'ecommerce' })
          .returning();
        const [src] = await tx
          .insert(sources)
          .values({ orgId: org.id, projectId: proj.id, provenance: 'request', text: rawText })
          .returning();
        return { proj, src };
      });
      return { orgId: org.id, projectId: created.proj.id, sourceId: created.src.id };
    } finally {
      await client.end();
    }
  }

  test('Gate 3 Demo: kill worker mid-execution, restart, recover, and persist without duplicates', async () => {
    const { orgId, projectId, sourceId } = await seedSource(
      'We need an online store with Stripe checkout and local delivery.'
    );
    const { client, db } = createDb(appUrl);

    // 1. Start worker #1 that fails mid-execution (simulating crash/interruption on attempt 1)
    const worker1 = await startAnalysisWorker({
      databaseUrl: appUrl,
      db,
      queueOptions: { pollingIntervalSeconds: 0.5, retryLimit: 2, retryDelay: 1, retryBackoff: false },
      runAnalysis: async () => {
        throw new Error('Simulated worker crash mid-execution');
      },
    });

    const jobId = crypto.randomUUID();
    await enqueueAnalysisJob({
      boss: worker1.boss,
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

    // Wait until worker #1 picks up and fails attempt 1 -> RETRYING
    await waitForCondition(async () => {
      return withOrgTx(db, orgId, async (tx) => {
        const rows = await tx.select().from(analysisJobs).where(eq(analysisJobs.id, jobId));
        return rows[0]?.state === 'RETRYING' && rows[0]?.attempt >= 1;
      });
    });

    // Kill worker #1
    await worker1.stop();

    // 2. Restart worker #2 with normal pipeline
    const worker2 = await startAnalysisWorker({
      databaseUrl: appUrl,
      db,
      queueOptions: { pollingIntervalSeconds: 0.5, retryLimit: 2, retryDelay: 1, retryBackoff: false },
    });

    try {
      await waitForCondition(async () => {
        return withOrgTx(db, orgId, async (tx) => {
          const rows = await tx.select().from(analysisJobs).where(eq(analysisJobs.id, jobId));
          return rows[0]?.state === 'COMPLETED';
        });
      });

      const persisted = await withOrgTx(db, orgId, async (tx) => {
        const runs = await tx.select().from(analysisRuns).where(eq(analysisRuns.sourceId, sourceId));
        const segs = await tx.select().from(segments).where(eq(segments.sourceId, sourceId));
        const claimRows = await tx.select().from(claims).where(eq(claims.projectId, projectId));
        return { runs, segs, claimRows };
      });

      expect(persisted.runs).toHaveLength(1);
      expect(persisted.segs.length).toBeGreaterThan(0);
      expect(persisted.claimRows.length).toBeGreaterThan(0);
    } finally {
      await worker2.stop();
      await client.end();
    }
  }, 45_000);

  test('cancelled job is skipped by worker and produces zero ledger rows', async () => {
    const { orgId, projectId, sourceId } = await seedSource(
      'We need a booking portal with calendar.'
    );
    const { client, db } = createDb(appUrl);
    const worker = await startAnalysisWorker({
      databaseUrl: appUrl,
      db,
      queueOptions: { pollingIntervalSeconds: 5 },
    });

    try {
      const jobId = crypto.randomUUID();
      await withOrgTx(db, orgId, async (tx) => {
        await tx.insert(analysisJobs).values({
          id: jobId,
          orgId,
          projectId,
          sourceId,
          pipelineVersion: 'p3-cancel-test',
          jobType: 'analyze_source',
          state: 'CANCELLED',
          idempotencyKey: `cancel-${sourceId}`,
        });
      });

      const { processQueuedJob } = await import('../worker');
      const res = await processQueuedJob({
        db,
        payload: {
          jobId,
          orgId,
          projectId,
          sourceId,
          pipelineVersion: 'p3-cancel-test',
          jobType: 'analyze_source',
          inputRefs: { catalogueVersionId: DEFAULT_CATALOGUE_VERSION_ID, vagueTermFilter: 'saas' },
          createdAt: new Date().toISOString(),
          metadata: {},
          idempotencyKey: `cancel-${sourceId}`,
        },
      });
      expect(res.status).toBe('skipped');

      const runs = await withOrgTx(db, orgId, async (tx) =>
        tx.select().from(analysisRuns).where(eq(analysisRuns.sourceId, sourceId))
      );
      expect(runs).toHaveLength(0);
    } finally {
      await worker.stop();
      await client.end();
    }
  }, 30_000);
});
