import fs from 'node:fs';
import path from 'node:path';
import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq } from 'drizzle-orm';
import postgres from 'postgres';
import { createDb } from '../db/client';
import { DEMO_IDS, resetMutableDemoData, seedDemo } from '../db/demoSeed';
import { approvals, baselineVersions, claims, projects } from '../db/schema';

describe('Phase 8 Demo Seed & Safe Reset (PostgreSQL 16)', () => {
  let container: StartedPostgreSqlContainer;
  let adminUrl = '';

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

    const migDir = path.resolve(__dirname, '../db/migrations');
    for (const file of [
      '0001_init.sql',
      '0002_jobs.sql',
      '0003_versioning.sql',
      '0004_phase4_core.sql',
      '0005_indexes.sql',
      '0006_phase5_collab.sql',
      '0007_phase6_intake_insights.sql',
    ]) {
      await adminSql.unsafe(fs.readFileSync(path.join(migDir, file), 'utf8'));
    }
    await adminSql.end();
  }, 90_000);

  afterAll(async () => {
    if (container) await container.stop();
  }, 30_000);

  test('seedDemo is idempotent, resetMutableDemoData clears only mutable demo rows, and production is blocked', async () => {
    // Idempotent double-seed
    await seedDemo(adminUrl);
    await seedDemo(adminUrl);

    const { client, db } = createDb(adminUrl);
    try {
      const p1 = await db.select().from(projects).where(eq(projects.id, DEMO_IDS.projectId));
      const c1 = await db.select().from(claims).where(eq(claims.orgId, DEMO_IDS.orgId));
      const bv1 = await db.select().from(baselineVersions).where(eq(baselineVersions.orgId, DEMO_IDS.orgId));
      const ap1 = await db.select().from(approvals).where(eq(approvals.orgId, DEMO_IDS.orgId));
      expect(p1).toHaveLength(1);
      expect(c1).toHaveLength(2);
      expect(bv1).toHaveLength(1);
      expect(ap1).toHaveLength(1);

      // Safe reset removes mutable rows while preserving immutable baseline_versions & approvals
      await resetMutableDemoData(adminUrl);
      const p2 = await db.select().from(projects).where(eq(projects.id, DEMO_IDS.projectId));
      const c2 = await db.select().from(claims).where(eq(claims.orgId, DEMO_IDS.orgId));
      const bv2 = await db.select().from(baselineVersions).where(eq(baselineVersions.orgId, DEMO_IDS.orgId));
      const ap2 = await db.select().from(approvals).where(eq(approvals.orgId, DEMO_IDS.orgId));
      expect(p2).toHaveLength(0);
      expect(c2).toHaveLength(0);
      expect(bv2).toHaveLength(1);
      expect(ap2).toHaveLength(1);

      // Reseed works cleanly after reset
      await seedDemo(adminUrl);
      const p3 = await db.select().from(projects).where(eq(projects.id, DEMO_IDS.projectId));
      expect(p3).toHaveLength(1);

      // Production safety guard
      const origEnv = process.env.NODE_ENV;
      Object.assign(process.env, { NODE_ENV: 'production' });
      try {
        await expect(seedDemo(adminUrl)).rejects.toThrow(/NODE_ENV=production/);
        await expect(resetMutableDemoData(adminUrl)).rejects.toThrow(/NODE_ENV=production/);
      } finally {
        Object.assign(process.env, { NODE_ENV: origEnv });
      }
    } finally {
      await client.end();
    }
  }, 60_000);
});
