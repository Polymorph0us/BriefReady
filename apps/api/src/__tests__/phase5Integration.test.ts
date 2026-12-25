import fs from 'node:fs';
import path from 'node:path';
import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { asc, eq } from 'drizzle-orm';
import postgres from 'postgres';
import { ClaimView } from '@briefready/contracts';
import {
  classifyIncomingRequest,
  computeBaselineHash,
  generateShareToken,
  generateVerificationCode,
  hashSecretToken,
  verifyAuditChain,
} from '@briefready/core';
import { appendAuditEntry, enqueueOutboxEvent } from '../auditAndOutbox';
import { createDb, withOrgTx } from '../db/client';
import {
  approvals,
  auditChain,
  baselines,
  baselineVersions,
  changeInboxItems,
  changeRequests,
  claimComments,
  claims,
  organisations,
  outboxEvents,
  projects,
  shareLinks,
  verificationCodes,
} from '../db/schema';
import { runMigrations } from '../db/migrate';
import { seedCatalogue } from '../db/seed';
import { processOutboxBatch } from '../../../worker/src/outboxWorker';

describe('Phase 5 Security, Immutability, Outbox, Audit Chain & Gate 5 Full Workflow (real PostgreSQL)', () => {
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
    if (container) await container.stop();
  }, 30_000);

  test('executes full Gate 5 workflow, enforces immutability, RLS isolation, outbox retry, and audit integrity', async () => {
    const { client, db } = createDb(appUrl);
    try {
      const [orgA] = await db.insert(organisations).values({ name: 'Org A' }).returning();
      const [orgB] = await db.insert(organisations).values({ name: 'Org B' }).returning();

      // 1. Create project, claim, baseline v1 (immutable + canonical SHA-256)
      const setup = await withOrgTx(db, orgA.id, async (tx) => {
        const [proj] = await tx
          .insert(projects)
          .values({ orgId: orgA.id, name: 'Bakery Site', templateHint: 'ecommerce' })
          .returning();
        const [claim] = await tx
          .insert(claims)
          .values({
            orgId: orgA.id,
            projectId: proj.id,
            slotId: 'slot-payment',
            title: 'Stripe checkout',
            category: 'Payments',
            state: 'Confirmed',
            provenance: 'request',
          })
          .returning();

        // 5.3 Comment attached to claim
        await tx.insert(claimComments).values({
          orgId: orgA.id,
          projectId: proj.id,
          claimId: claim.id,
          authorEmail: 'owner@orga.test',
          authorRole: 'owner',
          body: 'Confirm Stripe fee handling.',
        });

        const snapshot: ClaimView[] = [
          {
            id: claim.id,
            projectId: proj.id,
            slotId: claim.slotId,
            title: claim.title,
            category: 'Payments',
            state: 'Confirmed',
            provenance: 'request',
            supportingEvidence: [],
            verificationResult: { supportChecksPassed: true, reasons: [] },
            conflictIds: [],
            questionIds: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            version: 1,
          },
        ];
        const canonicalHash = computeBaselineHash(snapshot);

        const [baseline] = await tx
          .insert(baselines)
          .values({ orgId: orgA.id, projectId: proj.id, name: 'v1 Baseline', createdBy: 'owner@orga.test' })
          .returning();
        const [ver] = await tx
          .insert(baselineVersions)
          .values({
            orgId: orgA.id,
            baselineId: baseline.id,
            projectId: proj.id,
            versionNumber: 1,
            canonicalHash,
            claimsSnapshot: snapshot,
            createdBy: 'owner@orga.test',
          })
          .returning();

        // 5.4 Share link stores ONLY token_hash
        const rawToken = generateShareToken();
        const tokenHash = hashSecretToken(rawToken);
        const [link] = await tx
          .insert(shareLinks)
          .values({
            orgId: orgA.id,
            projectId: proj.id,
            baselineVersionId: ver.id,
            tokenHash,
            clientEmail: 'client@bakery.test',
            expiresAt: new Date(Date.now() + 86_400_000),
            createdBy: 'owner@orga.test',
          })
          .returning();

        // 5.5 Transactional outbox event
        await enqueueOutboxEvent(tx, {
          orgId: orgA.id,
          projectId: proj.id,
          eventType: 'SHARE_LINK_CREATED',
          recipientEmail: 'client@bakery.test',
          idempotencyKey: `share:${link.id}`,
        });

        // 5.7 Version-bound approval
        const code = generateVerificationCode();
        const [codeRow] = await tx
          .insert(verificationCodes)
          .values({
            orgId: orgA.id,
            shareLinkId: link.id,
            email: 'client@bakery.test',
            codeHash: hashSecretToken(code),
            expiresAt: new Date(Date.now() + 900_000),
          })
          .returning();
        const [approval] = await tx
          .insert(approvals)
          .values({
            orgId: orgA.id,
            projectId: proj.id,
            baselineVersionId: ver.id,
            versionHash: ver.canonicalHash,
            approverEmail: 'client@bakery.test',
            approverName: 'Sarah Baker',
            verificationCodeId: codeRow.id,
          })
          .returning();

        // 5.8 Append to hash-linked audit chain
        await appendAuditEntry(tx, {
          orgId: orgA.id,
          projectId: proj.id,
          action: 'BASELINE_CREATED',
          actor: 'owner@orga.test',
          entityType: 'baseline_version',
          entityId: ver.id,
          metadata: { canonicalHash },
        });
        await appendAuditEntry(tx, {
          orgId: orgA.id,
          projectId: proj.id,
          action: 'BASELINE_APPROVED',
          actor: 'client@bakery.test',
          entityType: 'approval',
          entityId: approval.id,
          metadata: { versionHash: ver.canonicalHash },
        });

        // 5.9 Change inbox & formal change request
        const classified = classifyIncomingRequest({
          requestText: 'Add a native iOS loyalty app',
          approvedClaims: snapshot,
        });
        const [inbox] = await tx
          .insert(changeInboxItems)
          .values({
            orgId: orgA.id,
            projectId: proj.id,
            baselineVersionId: ver.id,
            requestText: 'Add a native iOS loyalty app',
            suggestedClassification: classified.classification,
            finalClassification: 'NEW_REQUEST',
            explanation: classified.explanation,
            reviewStatus: 'ACCEPTED',
            reviewedBy: 'owner@orga.test',
          })
          .returning();
        const [cr] = await tx
          .insert(changeRequests)
          .values({
            orgId: orgA.id,
            projectId: proj.id,
            inboxItemId: inbox.id,
            classification: 'NEW_REQUEST',
            title: 'Add a native iOS loyalty app',
            description: 'Add a native iOS loyalty app',
            status: 'OPEN',
            createdBy: 'owner@orga.test',
          })
          .returning();

        return { proj, ver, approval, cr, tokenHash, rawToken };
      });

      expect(setup.tokenHash).not.toBe(setup.rawToken);
      expect(setup.cr.classification).toBe('NEW_REQUEST');

      // 5.2 DB immutability trigger blocks UPDATE on baseline_versions
      await expect(
        withOrgTx(db, orgA.id, async (tx) => {
          await tx
            .update(baselineVersions)
            .set({ versionNumber: 99 })
            .where(eq(baselineVersions.id, setup.ver.id));
        })
      ).rejects.toThrow();

      // 5.8 DB immutability trigger blocks DELETE on audit_chain
      await expect(
        withOrgTx(db, orgA.id, async (tx) => {
          await tx.delete(auditChain).where(eq(auditChain.orgId, orgA.id));
        })
      ).rejects.toThrow();

      // 5.8 Verify valid audit chain
      const chainRows = await withOrgTx(db, orgA.id, (tx) =>
        tx.select().from(auditChain).orderBy(asc(auditChain.seq))
      );
      expect(
        verifyAuditChain(
          chainRows.map((r) => ({
            orgId: r.orgId,
            projectId: r.projectId,
            seq: r.seq,
            action: r.action,
            actor: r.actor,
            entityType: r.entityType,
            entityId: r.entityId,
            metadata: (r.metadata as Record<string, unknown>) ?? {},
            prevHash: r.prevHash,
            entryHash: r.entryHash,
            createdAt: r.createdAt,
          }))
        ).valid
      ).toBe(true);

      // 5.5 Outbox retry & eventual delivery
      const failRun = await processOutboxBatch({
        db,
        orgId: orgA.id,
        emailSender: async () => ({ delivered: false, error: '503 outage' }),
      });
      expect(failRun.retried).toBe(1);

      // Force next_attempt_at to past and retry with working sender
      await withOrgTx(db, orgA.id, async (tx) => {
        await tx
          .update(outboxEvents)
          .set({ nextAttemptAt: new Date(Date.now() - 1000) })
          .where(eq(outboxEvents.orgId, orgA.id));
      });
      const okRun = await processOutboxBatch({
        db,
        orgId: orgA.id,
        emailSender: async () => ({ delivered: true }),
      });
      expect(okRun.sent).toBe(1);

      // Cross-tenant isolation: Org B sees 0 projects, 0 baselines, 0 audit entries
      const orgBData = await withOrgTx(db, orgB.id, async (tx) => ({
        projects: await tx.select().from(projects),
        baselines: await tx.select().from(baselines),
        audit: await tx.select().from(auditChain),
      }));
      expect(orgBData.projects).toHaveLength(0);
      expect(orgBData.baselines).toHaveLength(0);
      expect(orgBData.audit).toHaveLength(0);

      // 5.1 Hard-delete project preserves immutable approval & audit records
      await withOrgTx(db, orgA.id, async (tx) => {
        await tx.delete(projects).where(eq(projects.id, setup.proj.id));
      });
      const preserved = await withOrgTx(db, orgA.id, async (tx) => ({
        approvals: await tx.select().from(approvals).where(eq(approvals.id, setup.approval.id)),
        audit: await tx.select().from(auditChain).where(eq(auditChain.orgId, orgA.id)),
      }));
      expect(preserved.approvals).toHaveLength(1);
      expect(preserved.audit.length).toBeGreaterThanOrEqual(2);
    } finally {
      await client.end();
    }
  }, 60_000);
});
