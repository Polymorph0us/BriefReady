import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq } from 'drizzle-orm';
import postgres from 'postgres';
import {
  computeAnalyticsDashboard,
  LocalObjectStorage,
  parseDocumentIsolated,
  validateDocumentUpload,
} from '@briefready/core/phase6';
import { appendAuditEntry } from '../auditAndOutbox';
import { createDb, withOrgTx } from '../db/client';
import {
  approvals,
  baselines,
  baselineVersions,
  changeInboxItems,
  changeRequests,
  claimDocumentEvidence,
  claims,
  documentEvidence,
  documentProcessingRuns,
  documents,
  organisations,
  projectQuestions,
  projects,
  shareLinks,
} from '../db/schema';
import { seedCatalogue } from '../db/seed';

function buildMultiPagePdf(): Buffer {
  const pages = ['Scope includes online ordering.', 'Delivery radius is 15 miles.'];
  const objs = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>\nendobj',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>\nendobj',
    `4 0 obj\n<< /Length ${pages[0].length + 24} >>\nstream\nBT /F1 12 Tf (${pages[0]}) Tj ET\nendstream\nendobj`,
    '5 0 obj\n<< /Type /Page /Parent 2 0 R /Contents 6 0 R >>\nendobj',
    `6 0 obj\n<< /Length ${pages[1].length + 24} >>\nstream\nBT /F1 12 Tf (${pages[1]}) Tj ET\nendstream\nendobj`,
  ];
  return Buffer.from(`%PDF-1.4\n${objs.join('\n')}\n%%EOF\n`, 'latin1');
}

describe('Phase 6 Integration: Upload, RLS Isolation, Evidence->Claim->Baseline->Analytics (PostgreSQL 16)', () => {
  let container: StartedPostgreSqlContainer;
  let adminUrl = '';
  let appUrl = '';
  let tmpStorageDir = '';

  beforeAll(async () => {
    tmpStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'briefready-p6-int-'));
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
    await seedCatalogue(adminUrl);

    const url = new URL(adminUrl);
    url.username = 'briefready_app';
    url.password = 'briefready_app_password';
    appUrl = url.toString();
  }, 90_000);

  afterAll(async () => {
    if (container) await container.stop();
    if (tmpStorageDir) fs.rmSync(tmpStorageDir, { recursive: true, force: true });
  }, 30_000);

  test('end-to-end document -> page evidence -> claim -> baseline -> approval -> change -> analytics + RLS isolation', async () => {
    const { client, db } = createDb(appUrl);
    const storage = new LocalObjectStorage(tmpStorageDir);

    try {
      const [orgA] = await db.insert(organisations).values({ name: 'Org A' }).returning();
      const [orgB] = await db.insert(organisations).values({ name: 'Org B' }).returning();

      const pdfBuf = buildMultiPagePdf();
      const val = validateDocumentUpload({
        filename: 'bakery-brief.pdf',
        mimeType: 'application/pdf',
        content: pdfBuf,
      });
      expect(val.valid).toBe(true);

      const parsed = await parseDocumentIsolated('pdf', pdfBuf);
      expect(parsed.ok).toBe(true);
      expect(parsed.pages).toHaveLength(2);

      // 1. Ingest document, page-level evidence, claim, baseline, approval, change, and analytics data in Org A
      const created = await withOrgTx(db, orgA.id, async (tx) => {
        const [proj] = await tx
          .insert(projects)
          .values({ orgId: orgA.id, name: 'Bakery Web', templateHint: 'ecommerce' })
          .returning();

        const storageKey = storage.buildTenantKey(orgA.id, proj.id, 'pdf');
        await storage.putObject(storageKey, pdfBuf);

        const [doc] = await tx
          .insert(documents)
          .values({
            orgId: orgA.id,
            projectId: proj.id,
            originalFilename: val.safeFilename!,
            fileType: 'pdf',
            fileSizeBytes: pdfBuf.length,
            mimeType: 'application/pdf',
            sha256Hash: val.sha256Hash!,
            storageKey,
            status: 'COMPLETED',
            parserVersion: parsed.parserVersion,
            pageCount: parsed.pages!.length,
            version: 1,
          })
          .returning();

        await tx.insert(documentProcessingRuns).values({
          orgId: orgA.id,
          documentId: doc.id,
          parserVersion: parsed.parserVersion,
          status: 'COMPLETED',
          pageCount: 2,
          evidenceCount: 2,
          durationMs: parsed.durationMs,
        });

        const evInserted = await tx
          .insert(documentEvidence)
          .values(
            parsed.pages!.map((p) => ({
              orgId: orgA.id,
              projectId: proj.id,
              documentId: doc.id,
              documentVersion: 1,
              sourceFileHash: val.sha256Hash!,
              fileType: 'pdf',
              pageNumber: p.pageNumber,
              pageIndex: p.pageIndex,
              paragraphId: `pdf-p${p.pageNumber}-b1`,
              sectionType: 'page_block',
              charStart: 0,
              charEnd: p.text.length,
              excerpt: p.text,
              extractionMethod: 'pdf-flate-text-v1',
              parserVersion: parsed.parserVersion,
              confidence: 1.0,
              reviewStatus: 'VERIFIED',
            }))
          )
          .returning();

        const [claim] = await tx
          .insert(claims)
          .values({
            orgId: orgA.id,
            projectId: proj.id,
            slotId: 'delivery',
            title: 'Delivery radius is 15 miles.',
            category: 'Feature',
            state: 'Confirmed',
            provenance: 'request',
          })
          .returning();

        await tx.insert(claimDocumentEvidence).values({
          orgId: orgA.id,
          claimId: claim.id,
          documentEvidenceId: evInserted[1].id,
        });

        const [bl] = await tx
          .insert(baselines)
          .values({ orgId: orgA.id, projectId: proj.id, name: 'v1' })
          .returning();
        const [bv] = await tx
          .insert(baselineVersions)
          .values({
            orgId: orgA.id,
            baselineId: bl.id,
            projectId: proj.id,
            versionNumber: 1,
            canonicalHash: 'a'.repeat(64),
            claimsSnapshot: [{ id: claim.id, title: claim.title }],
            createdBy: 'owner@orga.test',
          })
          .returning();

        const sharedAt = new Date('2026-05-01T10:00:00.000Z');
        const approvedAt = new Date('2026-05-01T14:00:00.000Z');
        await tx.insert(shareLinks).values({
          orgId: orgA.id,
          projectId: proj.id,
          baselineVersionId: bv.id,
          tokenHash: 'b'.repeat(64),
          expiresAt: new Date('2026-06-01T00:00:00.000Z'),
          createdAt: sharedAt,
        });
        await tx.insert(approvals).values({
          orgId: orgA.id,
          projectId: proj.id,
          baselineVersionId: bv.id,
          versionHash: bv.canonicalHash,
          approverEmail: 'client@example.com',
          approverName: 'Client',
          approvedAt,
        });
        await tx.insert(projectQuestions).values({
          orgId: orgA.id,
          projectId: proj.id,
          questionText: 'What is the delivery fee?',
          questionType: 'missing_info',
          priority: 'high',
          blockingImpact: 10,
          requiredClarification: 'Confirm fee.',
          status: 'OPEN',
          orderingReason: 'Blocking launch',
          createdAt: sharedAt,
        });
        const [inbox] = await tx
          .insert(changeInboxItems)
          .values({
            orgId: orgA.id,
            projectId: proj.id,
            baselineVersionId: bv.id,
            requestText: 'Expand delivery to 30 miles.',
            suggestedClassification: 'SCOPE_CHANGE',
            finalClassification: 'SCOPE_CHANGE',
            explanation: 'Conflicts with 15-mile baseline.',
            reviewStatus: 'ACCEPTED',
            createdAt: approvedAt,
          })
          .returning();
        await tx.insert(changeRequests).values({
          orgId: orgA.id,
          projectId: proj.id,
          inboxItemId: inbox.id,
          classification: 'SCOPE_CHANGE',
          title: '30-mile delivery',
          description: 'Expand radius',
          createdBy: 'owner@orga.test',
          createdAt: approvedAt,
        });

        await appendAuditEntry(tx, {
          orgId: orgA.id,
          projectId: proj.id,
          action: 'DOCUMENT_INGESTED',
          actor: 'owner@orga.test',
          entityType: 'document',
          entityId: doc.id,
          metadata: { sha256Hash: val.sha256Hash },
        });

        return { proj, doc, storageKey, evInserted, claim };
      });

      // 2. Verify cross-tenant RLS isolation: Org B sees ZERO records from Org A
      const orgBDocs = await withOrgTx(db, orgB.id, async (tx) => tx.select().from(documents));
      const orgBEv = await withOrgTx(db, orgB.id, async (tx) => tx.select().from(documentEvidence));
      const orgBRuns = await withOrgTx(db, orgB.id, async (tx) =>
        tx.select().from(documentProcessingRuns)
      );
      const orgBLinks = await withOrgTx(db, orgB.id, async (tx) =>
        tx.select().from(claimDocumentEvidence)
      );
      expect(orgBDocs).toHaveLength(0);
      expect(orgBEv).toHaveLength(0);
      expect(orgBRuns).toHaveLength(0);
      expect(orgBLinks).toHaveLength(0);

      // 3. Verify analytics computed from real persisted Org A records
      const dashboard = await withOrgTx(db, orgA.id, async (tx) => {
        const pRows = await tx.select({ id: projects.id }).from(projects);
        const qRows = await tx.select().from(projectQuestions);
        const slRows = await tx
          .select({
            id: shareLinks.id,
            projectId: shareLinks.projectId,
            baselineVersionId: shareLinks.baselineVersionId,
            versionHash: baselineVersions.canonicalHash,
            createdAt: shareLinks.createdAt,
          })
          .from(shareLinks)
          .innerJoin(baselineVersions, eq(shareLinks.baselineVersionId, baselineVersions.id));
        const aRows = await tx.select().from(approvals);
        const iRows = await tx.select().from(changeInboxItems);
        const crRows = await tx.select().from(changeRequests);

        return computeAnalyticsDashboard({
          window: { from: null, to: null, projectId: created.proj.id },
          projectIds: pRows.map((p) => p.id),
          questions: qRows.map((q) => ({ ...q, createdAt: q.createdAt.toISOString() })),
          portalSubmissions: [],
          shareLinks: slRows.map((s) => ({ ...s, createdAt: s.createdAt.toISOString() })),
          approvals: aRows.map((a) => ({ ...a, approvedAt: a.approvedAt.toISOString() })),
          changeInboxItems: iRows.map((i) => ({ ...i, createdAt: i.createdAt.toISOString() })),
          changeRequests: crRows.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() })),
        });
      });

      expect(dashboard.timeToApproval.averageHours).toBe(4);
      expect(dashboard.timeToApproval.approvedCount).toBe(1);
      expect(dashboard.missedSlots[0].slotKey).toBe('missing_info');
      expect(dashboard.changesPerProject.totalIncomingRequests).toBe(1);
      expect(dashboard.changesPerProject.totalAcceptedChangeRequests).toBe(1);

      // 4. Verify storage cleanup on deletion
      await storage.deleteObject(created.storageKey);
      expect(await storage.objectExists(created.storageKey)).toBe(false);
    } finally {
      await client.end();
    }
  }, 60_000);
});
