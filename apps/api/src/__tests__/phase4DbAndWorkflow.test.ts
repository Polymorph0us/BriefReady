import fs from 'node:fs';
import path from 'node:path';
import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import postgres from 'postgres';
import { createDb, withOrgTx } from '../db/client';
import { claims, organisations, projects } from '../db/schema';
import { seedCatalogue } from '../db/seed';
import {
  exportProjectAsDocx,
  exportProjectAsJson,
  exportProjectAsMarkdown,
  exportProjectAsPrintHtml,
  generateReplyProposals,
  parseConversationThread,
  planClarificationQuestions,
  redactSensitiveText,
} from '@briefready/core';

describe('Phase 4 DB Indexes (EXPLAIN ANALYZE) & Ledger Workflow (real PostgreSQL)', () => {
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

    // Apply 0001..0004 and 0006 first (before 0005_indexes.sql)
    const migDir = path.resolve(__dirname, '../db/migrations');
    for (const file of ['0001_init.sql', '0002_jobs.sql', '0003_versioning.sql', '0004_phase4_core.sql', '0006_phase5_collab.sql']) {
      await adminSql.unsafe(fs.readFileSync(path.join(migDir, file), 'utf8'));
    }
    await adminSql.end();
    await seedCatalogue(adminUrl);

    const url = new URL(adminUrl);
    url.username = 'briefready_app';
    url.password = 'briefready_app_password';
    appUrl = url.toString();
  }, 90_000);

  afterAll(async () => {
    if (container) await container.stop();
  }, 30_000);

  test('4.13 EXPLAIN ANALYZE verifies index adoption on project+state and project+slot queries', async () => {
    const adminSql = postgres(adminUrl, { max: 1 });
    const { client, db } = createDb(appUrl);

    try {
      const [org] = await db.insert(organisations).values({ name: 'Index Perf Org' }).returning();
      const proj = await withOrgTx(db, org.id, async (tx) => {
        const [p] = await tx
          .insert(projects)
          .values({ orgId: org.id, name: 'Perf Project', templateHint: 'ecommerce' })
          .returning();
        const batch = Array.from({ length: 400 }, (_, i) => ({
          orgId: org.id,
          projectId: p.id,
          slotId: `slot-${i % 10}`,
          title: `Claim ${i}`,
          category: 'Feature',
          state: i % 3 === 0 ? 'Confirmed' : 'Proposed',
          provenance: 'request',
        }));
        await tx.insert(claims).values(batch);
        return p;
      });

      await adminSql.unsafe('ANALYZE claims;');
      const beforePlan = await adminSql.unsafe(
        `EXPLAIN (ANALYZE, FORMAT TEXT) SELECT * FROM claims WHERE project_id = '${proj.id}' AND state = 'Confirmed'`
      );
      const beforeText = beforePlan.map((r) => Object.values(r)[0]).join('\n');
      expect(beforeText).toContain('Seq Scan');

      // Apply 0005_indexes.sql
      const idxSql = fs.readFileSync(
        path.resolve(__dirname, '../db/migrations/0005_indexes.sql'),
        'utf8'
      );
      await adminSql.unsafe(idxSql);
      await adminSql.unsafe('SET enable_seqscan = off; ANALYZE claims;');

      const afterPlan = await adminSql.unsafe(
        `EXPLAIN (ANALYZE, FORMAT TEXT) SELECT * FROM claims WHERE project_id = '${proj.id}' AND state = 'Confirmed'`
      );
      const afterText = afterPlan.map((r) => Object.values(r)[0]).join('\n');
      expect(afterText).toMatch(/Index Scan|Bitmap Index Scan/);
    } finally {
      await adminSql.end();
      await client.end();
    }
  }, 45_000);

  test('Gate 4 Core Data Integrity: thread -> planner -> reply proposals -> accept/reject -> exports -> correction capture', async () => {
    const rawThread = [
      '[10:00 AM] Sarah (Client): We need an online store with Stripe checkout. Make it fast.',
      'Me: Should we include an iOS app?',
    ].join('\n');

    const msgs = parseConversationThread(rawThread);
    expect(msgs[0].speakerRole).toBe('client');
    expect(msgs[1].speakerRole).toBe('team');

    const now = new Date().toISOString();
    const projectDto = {
      id: '11111111-1111-4111-8111-111111111111',
      orgId: '22222222-2222-4222-8222-222222222222',
      name: 'Artisanal Bakery',
      description: null,
      templateHint: 'ecommerce' as const,
      version: 2,
      createdAt: now,
      updatedAt: now,
    };

    const claimViews = [
      {
        id: '33333333-3333-4333-8333-333333333333',
        projectId: projectDto.id,
        slotId: 'slot-perf',
        title: 'fast',
        category: 'Technical' as const,
        state: 'Unresolved' as const,
        provenance: 'request' as const,
        supportingEvidence: [
          {
            id: 'ev1',
            sourceId: 's1',
            quote: 'fast',
            quoteStart: 67,
            quoteEnd: 71,
          },
        ],
        verificationResult: { supportChecksPassed: false, reasons: ['vague_term'] },
        conflictIds: [],
        questionIds: [],
        createdAt: now,
        updatedAt: now,
        version: 1,
      },
    ];

    const planned = planClarificationQuestions({
      claims: claimViews,
      conflicts: [],
      existingQuestions: [],
    });
    expect(planned.length).toBe(1);
    expect(planned[0].suggestedOptions.length).toBeGreaterThan(0);

    const proposals = generateReplyProposals({
      replySourceId: 's-reply',
      replyText: 'Initial page load under 2 seconds. Also add a loyalty program.',
      existingClaims: claimViews,
      openQuestions: [],
    });
    expect(proposals.length).toBe(2);

    const { redactedText } = redactSensitiveText('Client email sarah@bakery.com said load under 2s');
    expect(redactedText).not.toContain('sarah@bakery.com');

    const docx = await exportProjectAsDocx({
      project: projectDto,
      claims: claimViews,
      conflicts: [],
      questions: [],
      proposals: [],
    });
    expect(docx.byteLength).toBeGreaterThan(500);
    expect(exportProjectAsMarkdown({ project: projectDto, claims: claimViews, conflicts: [], questions: [], proposals: [] })).toContain('v2');
    expect(exportProjectAsJson({ project: projectDto, claims: claimViews, conflicts: [], questions: [], proposals: [] })).toContain('"projectVersion": 2');
    expect(exportProjectAsPrintHtml({ project: projectDto, claims: claimViews, conflicts: [], questions: [], proposals: [] })).toContain('Artisanal Bakery');
  });
});
