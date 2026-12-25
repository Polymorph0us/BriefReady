import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { computeBaselineHash } from '@briefready/core';
import { hashPassword } from '../auth';
import {
  approvals,
  baselines,
  baselineVersions,
  changeInboxItems,
  changeRequests,
  claimDocumentEvidence,
  claims,
  documentEvidence,
  documents,
  memberships,
  organisations,
  projectQuestions,
  projects,
  shareLinks,
  sources,
  users,
} from './schema';
import { seedCatalogue } from './seed';

/**
 * Fixed fictional demo IDs so seed is idempotent and reset touches ONLY demo data.
 * Never enabled in production (NODE_ENV === 'production').
 */
export const DEMO_IDS = {
  orgId: '00000000-0000-4000-8000-00000000d001',
  ownerId: '00000000-0000-4000-8000-00000000d011',
  editorId: '00000000-0000-4000-8000-00000000d012',
  viewerId: '00000000-0000-4000-8000-00000000d013',
  projectId: '00000000-0000-4000-8000-00000000d021',
  sourceId: '00000000-0000-4000-8000-00000000d031',
  claim1Id: '00000000-0000-4000-8000-00000000d041',
  claim2Id: '00000000-0000-4000-8000-00000000d042',
  docId: '00000000-0000-4000-8000-00000000d051',
  ev1Id: '00000000-0000-4000-8000-00000000d061',
  ev2Id: '00000000-0000-4000-8000-00000000d062',
  baselineId: '00000000-0000-4000-8000-00000000d071',
  baselineVersionId: '00000000-0000-4000-8000-00000000d072',
  shareLinkId: '00000000-0000-4000-8000-00000000d081',
  approvalId: '00000000-0000-4000-8000-00000000d082',
  questionId: '00000000-0000-4000-8000-00000000d091',
  inboxItemId: '00000000-0000-4000-8000-00000000d0a1',
  changeRequestId: '00000000-0000-4000-8000-00000000d0a2',
} as const;

export const DEMO_DEV_PASSWORD = 'demo-local-only-password';

function assertNotProduction(): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run demo seed/reset when NODE_ENV=production.');
  }
}

export async function seedDemo(databaseUrl: string): Promise<void> {
  assertNotProduction();
  await seedCatalogue(databaseUrl);

  const client = postgres(databaseUrl, { max: 1 });
  const db = drizzle(client);
  try {
    await db
      .insert(organisations)
      .values({ id: DEMO_IDS.orgId, name: 'Northstar Demo Studio (Fictional)' })
      .onConflictDoNothing();

    const pwHash = hashPassword(DEMO_DEV_PASSWORD);
    const demoUsers = [
      { id: DEMO_IDS.ownerId, email: 'owner@demo.briefready.local', name: 'Demo Owner', role: 'owner' },
      { id: DEMO_IDS.editorId, email: 'editor@demo.briefready.local', name: 'Demo Editor', role: 'admin' },
      { id: DEMO_IDS.viewerId, email: 'viewer@demo.briefready.local', name: 'Demo Viewer', role: 'viewer' },
    ];
    for (const u of demoUsers) {
      await db
        .insert(users)
        .values({ id: u.id, email: u.email, name: u.name, passwordHash: pwHash })
        .onConflictDoNothing();
      await db
        .insert(memberships)
        .values({ orgId: DEMO_IDS.orgId, userId: u.id, role: u.role })
        .onConflictDoNothing();
    }

    await db
      .insert(projects)
      .values({
        id: DEMO_IDS.projectId,
        orgId: DEMO_IDS.orgId,
        name: 'Artisanal Bakery Storefront (Demo)',
        description: 'Fictional end-to-end demo showcasing BriefReady Phases 0–6.',
        templateHint: 'ecommerce',
      })
      .onConflictDoNothing();

    await db
      .insert(sources)
      .values({
        id: DEMO_IDS.sourceId,
        orgId: DEMO_IDS.orgId,
        projectId: DEMO_IDS.projectId,
        provenance: 'request',
        author: 'Fictional Client (client@demo.briefready.local)',
        text: 'We need an online storefront for our bakery with Stripe checkout and local delivery within 15 miles. Target launch is June 2026. Make it fast and easy to use.',
      })
      .onConflictDoNothing();

    await db
      .insert(claims)
      .values([
        {
          id: DEMO_IDS.claim1Id,
          orgId: DEMO_IDS.orgId,
          projectId: DEMO_IDS.projectId,
          slotId: 'payments',
          title: 'Accept online payments via Stripe checkout.',
          category: 'Feature',
          state: 'Confirmed',
          provenance: 'request',
        },
        {
          id: DEMO_IDS.claim2Id,
          orgId: DEMO_IDS.orgId,
          projectId: DEMO_IDS.projectId,
          slotId: 'delivery',
          title: 'Local delivery radius is 15 miles.',
          category: 'Feature',
          state: 'Confirmed',
          provenance: 'request',
        },
      ])
      .onConflictDoNothing();

    const fakePdfHash = 'd'.repeat(64);
    await db
      .insert(documents)
      .values({
        id: DEMO_IDS.docId,
        orgId: DEMO_IDS.orgId,
        projectId: DEMO_IDS.projectId,
        originalFilename: 'bakery-scope-demo.pdf',
        fileType: 'pdf',
        fileSizeBytes: 1024,
        mimeType: 'application/pdf',
        sha256Hash: fakePdfHash,
        storageKey: `tenants/${DEMO_IDS.orgId}/projects/${DEMO_IDS.projectId}/demo-bakery-scope.pdf`,
        status: 'COMPLETED',
        parserVersion: 'p6-parser-v1',
        pageCount: 2,
        version: 1,
      })
      .onConflictDoNothing();

    await db
      .insert(documentEvidence)
      .values([
        {
          id: DEMO_IDS.ev1Id,
          orgId: DEMO_IDS.orgId,
          projectId: DEMO_IDS.projectId,
          documentId: DEMO_IDS.docId,
          documentVersion: 1,
          sourceFileHash: fakePdfHash,
          fileType: 'pdf',
          pageNumber: 1,
          pageIndex: 0,
          paragraphId: 'pdf-p1-b1',
          sectionType: 'page_block',
          charStart: 0,
          charEnd: 46,
          excerpt: 'Accept online payments via Stripe checkout.',
          extractionMethod: 'demo-seed',
          parserVersion: 'p6-parser-v1',
          confidence: 1.0,
          reviewStatus: 'VERIFIED',
        },
        {
          id: DEMO_IDS.ev2Id,
          orgId: DEMO_IDS.orgId,
          projectId: DEMO_IDS.projectId,
          documentId: DEMO_IDS.docId,
          documentVersion: 1,
          sourceFileHash: fakePdfHash,
          fileType: 'pdf',
          pageNumber: 2,
          pageIndex: 1,
          paragraphId: 'pdf-p2-b1',
          sectionType: 'page_block',
          charStart: 0,
          charEnd: 31,
          excerpt: 'Local delivery radius is 15 miles.',
          extractionMethod: 'demo-seed',
          parserVersion: 'p6-parser-v1',
          confidence: 1.0,
          reviewStatus: 'VERIFIED',
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(claimDocumentEvidence)
      .values([
        { orgId: DEMO_IDS.orgId, claimId: DEMO_IDS.claim1Id, documentEvidenceId: DEMO_IDS.ev1Id },
        { orgId: DEMO_IDS.orgId, claimId: DEMO_IDS.claim2Id, documentEvidenceId: DEMO_IDS.ev2Id },
      ])
      .onConflictDoNothing();

    const nowIso = '2026-05-01T10:00:00.000Z';
    const snapshot = [
      {
        id: DEMO_IDS.claim1Id,
        projectId: DEMO_IDS.projectId,
        slotId: 'payments',
        title: 'Accept online payments via Stripe checkout.',
        category: 'Feature' as const,
        state: 'Confirmed' as const,
        provenance: 'request' as const,
        supportingEvidence: [
          {
            id: DEMO_IDS.ev1Id,
            sourceId: DEMO_IDS.sourceId,
            quote: 'Stripe checkout',
            quoteStart: 42,
            quoteEnd: 57,
          },
        ],
        whyThisState: 'Exact verbatim quote verified from source brief and PDF page 1.',
        verificationResult: { supportChecksPassed: true, reasons: ['verbatim_quote'] },
        conflictIds: [],
        questionIds: [],
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: DEMO_IDS.claim2Id,
        projectId: DEMO_IDS.projectId,
        slotId: 'delivery',
        title: 'Local delivery radius is 15 miles.',
        category: 'Feature' as const,
        state: 'Confirmed' as const,
        provenance: 'request' as const,
        supportingEvidence: [
          {
            id: DEMO_IDS.ev2Id,
            sourceId: DEMO_IDS.sourceId,
            quote: 'local delivery within 15 miles',
            quoteStart: 62,
            quoteEnd: 92,
          },
        ],
        whyThisState: 'Exact verbatim quote verified from source brief and PDF page 2.',
        verificationResult: { supportChecksPassed: true, reasons: ['verbatim_quote'] },
        conflictIds: [],
        questionIds: [],
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
    const canonicalHash = computeBaselineHash(snapshot);

    await db
      .insert(baselines)
      .values({ id: DEMO_IDS.baselineId, orgId: DEMO_IDS.orgId, projectId: DEMO_IDS.projectId, name: 'Bakery Scope v1' })
      .onConflictDoNothing();

    await db
      .insert(baselineVersions)
      .values({
        id: DEMO_IDS.baselineVersionId,
        orgId: DEMO_IDS.orgId,
        baselineId: DEMO_IDS.baselineId,
        projectId: DEMO_IDS.projectId,
        versionNumber: 1,
        canonicalHash,
        claimsSnapshot: snapshot,
        createdBy: 'owner@demo.briefready.local',
      })
      .onConflictDoNothing();

    await db
      .insert(shareLinks)
      .values({
        id: DEMO_IDS.shareLinkId,
        orgId: DEMO_IDS.orgId,
        projectId: DEMO_IDS.projectId,
        baselineVersionId: DEMO_IDS.baselineVersionId,
        tokenHash: 'e'.repeat(64),
        clientEmail: 'client@demo.briefready.local',
        expiresAt: new Date('2027-12-31T23:59:59.000Z'),
        createdBy: 'owner@demo.briefready.local',
        createdAt: new Date('2026-05-01T10:00:00.000Z'),
      })
      .onConflictDoNothing();

    await db
      .insert(approvals)
      .values({
        id: DEMO_IDS.approvalId,
        orgId: DEMO_IDS.orgId,
        projectId: DEMO_IDS.projectId,
        baselineVersionId: DEMO_IDS.baselineVersionId,
        versionHash: canonicalHash,
        approverEmail: 'client@demo.briefready.local',
        approverName: 'Fictional Client',
        approvedAt: new Date('2026-05-01T14:00:00.000Z'),
      })
      .onConflictDoNothing();

    await db
      .insert(projectQuestions)
      .values({
        id: DEMO_IDS.questionId,
        orgId: DEMO_IDS.orgId,
        projectId: DEMO_IDS.projectId,
        questionText: 'What load-time target defines "fast" for the storefront?',
        questionType: 'acceptance_criteria',
        priority: 'high',
        blockingImpact: 8,
        requiredClarification: 'Specify measurable response/load-time threshold.',
        status: 'OPEN',
        orderingReason: 'Vague term blocks performance sign-off.',
        createdAt: new Date('2026-05-01T11:00:00.000Z'),
      })
      .onConflictDoNothing();

    await db
      .insert(changeInboxItems)
      .values({
        id: DEMO_IDS.inboxItemId,
        orgId: DEMO_IDS.orgId,
        projectId: DEMO_IDS.projectId,
        baselineVersionId: DEMO_IDS.baselineVersionId,
        requestText: 'Can we expand local delivery to 30 miles for weekend orders?',
        submittedBy: 'client@demo.briefready.local',
        suggestedClassification: 'SCOPE_CHANGE',
        finalClassification: 'SCOPE_CHANGE',
        explanation: 'Expands the approved 15-mile delivery radius recorded in Page 2.',
        reviewStatus: 'ACCEPTED',
        reviewedBy: 'owner@demo.briefready.local',
        createdAt: new Date('2026-05-02T09:00:00.000Z'),
      })
      .onConflictDoNothing();

    await db
      .insert(changeRequests)
      .values({
        id: DEMO_IDS.changeRequestId,
        orgId: DEMO_IDS.orgId,
        projectId: DEMO_IDS.projectId,
        inboxItemId: DEMO_IDS.inboxItemId,
        classification: 'SCOPE_CHANGE',
        title: 'Expand delivery radius to 30 miles',
        description: 'Weekend-only expansion beyond approved 15-mile baseline.',
        status: 'OPEN',
        createdBy: 'owner@demo.briefready.local',
        createdAt: new Date('2026-05-02T09:30:00.000Z'),
      })
      .onConflictDoNothing();
  } finally {
    await client.end();
  }
}

/**
 * Safely deletes ONLY mutable demonstration rows for DEMO_IDS.orgId.
 * Immutable tables (baseline_versions, approvals, audit_chain) are intentionally preserved
 * in accordance with the database immutability triggers.
 */
export async function resetMutableDemoData(databaseUrl: string): Promise<void> {
  assertNotProduction();
  const client = postgres(databaseUrl, { max: 1 });
  const db = drizzle(client);
  try {
    await db.delete(changeRequests).where(eq(changeRequests.orgId, DEMO_IDS.orgId));
    await db.delete(changeInboxItems).where(eq(changeInboxItems.orgId, DEMO_IDS.orgId));
    await db.delete(projectQuestions).where(eq(projectQuestions.orgId, DEMO_IDS.orgId));
    await db.delete(claimDocumentEvidence).where(eq(claimDocumentEvidence.orgId, DEMO_IDS.orgId));
    await db.delete(documentEvidence).where(eq(documentEvidence.orgId, DEMO_IDS.orgId));
    await db.delete(documents).where(eq(documents.orgId, DEMO_IDS.orgId));
    await db.delete(claims).where(eq(claims.orgId, DEMO_IDS.orgId));
    await db.delete(sources).where(eq(sources.orgId, DEMO_IDS.orgId));
    await db.delete(projects).where(eq(projects.orgId, DEMO_IDS.orgId));
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  const url =
    process.env.DATABASE_ADMIN_URL ||
    process.env.DATABASE_URL ||
    'postgres://briefready_admin:briefready_dev_password@localhost:5432/briefready';
  const isReset = process.argv.includes('--reset');

  (isReset ? resetMutableDemoData(url) : seedDemo(url))
    .then(() => {
      console.log(
        isReset
          ? 'Mutable demo records cleared (immutable audit/baseline_versions preserved).'
          : 'Demo environment seeded cleanly.'
      );
    })
    .catch((err) => {
      console.error('Demo seed/reset failed:', err);
      process.exit(1);
    });
}
