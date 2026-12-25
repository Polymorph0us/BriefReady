import { and, asc, desc, eq, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  ApproveBaselineRequestSchema,
  ChangeClassification,
  ChangeClassificationSchema,
  ClaimView,
  CreateCommentRequestSchema,
  CreateShareLinkRequestSchema,
  PortalAnswerSubmissionSchema,
} from '@briefready/contracts';
import {
  classifyIncomingRequest,
  computeBaselineHash,
  computeSemanticDiff,
  generateShareToken,
  generateVerificationCode,
  hashSecretToken,
  hasPermission,
  searchApprovedScope,
  verifyAuditChain,
  verifySecretTokenHash,
} from '@briefready/core';
import { appendAuditEntry, enqueueOutboxEvent } from './auditAndOutbox';
import { DbClient, withOrgTx } from './db/client';
import {
  approvals,
  auditChain,
  baselines,
  baselineVersions,
  changeInboxItems,
  changeRequests,
  claimComments,
  claims,
  clientPortalSubmissions,
  evidence,
  projectQuestions,
  projects,
  retentionPolicies,
  shareLinks,
  sources,
  verificationCodes,
} from './db/schema';

export interface Phase5Deps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  app: any;
  db: DbClient;
  /** Optional admin DB client used only for token-hash -> org_id lookup before entering RLS tx */
  lookupDb?: DbClient;
  authenticate: (req: FastifyRequest, reply: FastifyReply, requireCsrf?: boolean) => Promise<void>;
  createError: (statusCode: number, code: string, message: string) => Error;
}

const MAX_VERIFY_ATTEMPTS = 5;

async function buildClaimViewsForProject(tx: DbClient, projectId: string): Promise<ClaimView[]> {
  const claimRows = await tx
    .select()
    .from(claims)
    .where(eq(claims.projectId, projectId))
    .orderBy(asc(claims.createdAt));

  const evRows = await tx
    .select({
      id: evidence.id,
      claimId: evidence.claimId,
      sourceId: evidence.sourceId,
      quote: evidence.quote,
      quoteStart: evidence.quoteStart,
      quoteEnd: evidence.quoteEnd,
    })
    .from(evidence)
    .innerJoin(claims, eq(evidence.claimId, claims.id))
    .where(eq(claims.projectId, projectId));

  const evByClaim = new Map<string, typeof evRows>();
  for (const ev of evRows) {
    const arr = evByClaim.get(ev.claimId) ?? [];
    arr.push(ev);
    evByClaim.set(ev.claimId, arr);
  }

  return claimRows.map((c) => ({
    id: c.id,
    projectId: c.projectId,
    slotId: c.slotId,
    title: c.title,
    category: c.category as ClaimView['category'],
    state: (c.state === 'Unclear' ? 'Unresolved' : c.state) as ClaimView['state'],
    provenance: c.provenance as ClaimView['provenance'],
    supportingEvidence: (evByClaim.get(c.id) ?? []).map((e) => ({
      id: e.id,
      sourceId: e.sourceId,
      quote: e.quote,
      quoteStart: e.quoteStart,
      quoteEnd: e.quoteEnd,
    })),
    verificationResult: (c.verificationResult as ClaimView['verificationResult']) ?? {
      supportChecksPassed: c.state === 'Confirmed',
      reasons: [],
    },
    conflictIds: [],
    questionIds: [],
    userDecision: (c.userDecision as ClaimView['userDecision']) ?? null,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
    version: c.version,
  }));
}

async function resolveShareLinkByRawToken(
  lookupDb: DbClient,
  rawToken: string,
  createError: Phase5Deps['createError']
) {
  if (!rawToken || rawToken.length < 16) {
    throw createError(400, 'INVALID_TOKEN', 'Malformed share token.');
  }
  const tokenHash = hashSecretToken(rawToken);
  const rows = await lookupDb
    .select()
    .from(shareLinks)
    .where(eq(shareLinks.tokenHash, tokenHash))
    .limit(1);
  const link = rows[0];
  if (!link) {
    throw createError(404, 'LINK_NOT_FOUND', 'Share link is invalid.');
  }
  if (link.revokedAt) {
    throw createError(403, 'LINK_REVOKED', 'Share link has been revoked.');
  }
  if (link.expiresAt.getTime() <= Date.now()) {
    throw createError(403, 'LINK_EXPIRED', 'Share link has expired.');
  }
  return link;
}

export function registerPhase5Routes(deps: Phase5Deps): void {
  const { app, db, authenticate, createError } = deps;
  const lookupDb = deps.lookupDb ?? db;

  // --- 5.1 Data Lifecycle: Full Export, Soft Delete with Retention, Purge ---
  app.get(
    '/v1/projects/:id/data-export',
    { schema: { params: z.object({ id: z.string().uuid() }) } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      if (!hasPermission(user.role, 'project:export')) {
        throw createError(403, 'FORBIDDEN', 'Insufficient permissions to export project data.');
      }
      const { id } = req.params as { id: string };

      const bundle = await withOrgTx(db, user.orgId, async (tx) => {
        const [proj] = await tx.select().from(projects).where(eq(projects.id, id)).limit(1);
        if (!proj) return null;
        const claimViews = await buildClaimViewsForProject(tx, id);
        const srcRows = await tx.select().from(sources).where(eq(sources.projectId, id));
        const versionRows = await tx
          .select()
          .from(baselineVersions)
          .where(eq(baselineVersions.projectId, id));
        const commentRows = await tx
          .select()
          .from(claimComments)
          .where(eq(claimComments.projectId, id));
        const approvalRows = await tx.select().from(approvals).where(eq(approvals.projectId, id));
        const inboxRows = await tx
          .select()
          .from(changeInboxItems)
          .where(eq(changeInboxItems.projectId, id));
        const changeReqRows = await tx
          .select()
          .from(changeRequests)
          .where(eq(changeRequests.projectId, id));
        return {
          exportedAt: new Date().toISOString(),
          project: proj,
          sources: srcRows,
          claims: claimViews,
          baselineVersions: versionRows,
          comments: commentRows,
          approvals: approvalRows,
          changeInbox: inboxRows,
          changeRequests: changeReqRows,
        };
      });
      if (!bundle) throw createError(404, 'NOT_FOUND', 'Project not found.');
      return bundle;
    }
  );

  app.delete(
    '/v1/projects/:id',
    { schema: { params: z.object({ id: z.string().uuid() }) } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasPermission(user.role, 'project:delete')) {
        throw createError(403, 'FORBIDDEN', 'Only owners may delete projects.');
      }
      const { id } = req.params as { id: string };

      const deleted = await withOrgTx(db, user.orgId, async (tx) => {
        const [policy] = await tx.select().from(retentionPolicies).limit(1);
        const retentionDays = policy?.projectRetentionDays ?? 30;
        const expiresAt = new Date(Date.now() + retentionDays * 86_400_000);
        const [proj] = await tx
          .update(projects)
          .set({ deletedAt: new Date(), retentionExpiresAt: expiresAt, updatedAt: new Date() })
          .where(and(eq(projects.id, id), isNull(projects.deletedAt)))
          .returning();
        if (!proj) return null;

        await appendAuditEntry(tx, {
          orgId: user.orgId,
          projectId: proj.id,
          action: 'PROJECT_SOFT_DELETED',
          actor: user.email,
          entityType: 'project',
          entityId: proj.id,
          metadata: { retentionExpiresAt: expiresAt.toISOString() },
        });
        return proj;
      });
      if (!deleted) throw createError(404, 'NOT_FOUND', 'Project not found or already deleted.');
      return { id: deleted.id, deletedAt: deleted.deletedAt, retentionExpiresAt: deleted.retentionExpiresAt };
    }
  );

  app.post('/v1/retention/purge', async (req: FastifyRequest, reply: FastifyReply) => {
    await authenticate(req, reply, true);
    const user = req.authUser!;
    if (!hasPermission(user.role, 'project:delete')) {
      throw createError(403, 'FORBIDDEN', 'Only owners may run retention purge.');
    }

    const purgedCount = await withOrgTx(db, user.orgId, async (tx) => {
      const expired = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(and(isNotNull(projects.deletedAt), lte(projects.retentionExpiresAt, new Date())));

      for (const proj of expired) {
        // Hard-delete project; approvals & audit_chain survive via ON DELETE SET NULL / no FK cascade
        await tx.delete(projects).where(eq(projects.id, proj.id));
        await appendAuditEntry(tx, {
          orgId: user.orgId,
          projectId: proj.id,
          action: 'PROJECT_PURGED',
          actor: user.email,
          entityType: 'project',
          entityId: proj.id,
        });
      }
      return expired.length;
    });
    return { purgedProjects: purgedCount };
  });

  // --- 5.2 Baselines, Immutable Versions, Canonical Hash, & Semantic Diff ---
  app.post(
    '/v1/projects/:id/baselines',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: z.object({ name: z.string().trim().min(1).max(120) }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasPermission(user.role, 'baseline:create')) {
        throw createError(403, 'FORBIDDEN', 'Insufficient permissions to create baseline.');
      }
      const { id } = req.params as { id: string };
      const { name } = req.body as { name: string };

      const created = await withOrgTx(db, user.orgId, async (tx) => {
        const [proj] = await tx.select().from(projects).where(eq(projects.id, id)).limit(1);
        if (!proj) return null;

        const snapshot = await buildClaimViewsForProject(tx, id);
        const canonicalHash = computeBaselineHash(snapshot);

        const [baseline] = await tx
          .insert(baselines)
          .values({ orgId: user.orgId, projectId: id, name, createdBy: user.email })
          .returning();

        const [version] = await tx
          .insert(baselineVersions)
          .values({
            orgId: user.orgId,
            baselineId: baseline.id,
            projectId: id,
            versionNumber: 1,
            parentVersionId: null,
            canonicalHash,
            claimsSnapshot: snapshot,
            createdBy: user.email,
          })
          .returning();

        await appendAuditEntry(tx, {
          orgId: user.orgId,
          projectId: id,
          action: 'BASELINE_CREATED',
          actor: user.email,
          entityType: 'baseline_version',
          entityId: version.id,
          metadata: { baselineId: baseline.id, versionNumber: 1, canonicalHash },
        });

        return { baseline, version };
      });

      if (!created) throw createError(404, 'NOT_FOUND', 'Project not found.');
      return reply.status(201).send(created);
    }
  );

  app.get(
    '/v1/projects/:id/baselines',
    { schema: { params: z.object({ id: z.string().uuid() }) } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      const { id } = req.params as { id: string };
      return withOrgTx(db, user.orgId, async (tx) => {
        const bs = await tx.select().from(baselines).where(eq(baselines.projectId, id));
        const vs = await tx
          .select()
          .from(baselineVersions)
          .where(eq(baselineVersions.projectId, id))
          .orderBy(desc(baselineVersions.versionNumber));
        return { baselines: bs, versions: vs };
      });
    }
  );

  app.post(
    '/v1/projects/:id/baselines/:baselineId/versions',
    { schema: { params: z.object({ id: z.string().uuid(), baselineId: z.string().uuid() }) } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasPermission(user.role, 'baseline:create')) {
        throw createError(403, 'FORBIDDEN', 'Insufficient permissions to create baseline version.');
      }
      const { id, baselineId } = req.params as { id: string; baselineId: string };

      const version = await withOrgTx(db, user.orgId, async (tx) => {
        const prevRows = await tx
          .select()
          .from(baselineVersions)
          .where(and(eq(baselineVersions.baselineId, baselineId), eq(baselineVersions.projectId, id)))
          .orderBy(desc(baselineVersions.versionNumber))
          .limit(1);
        const prev = prevRows[0];
        if (!prev) return null;

        const snapshot = await buildClaimViewsForProject(tx, id);
        const canonicalHash = computeBaselineHash(snapshot);

        const [next] = await tx
          .insert(baselineVersions)
          .values({
            orgId: user.orgId,
            baselineId,
            projectId: id,
            versionNumber: prev.versionNumber + 1,
            parentVersionId: prev.id,
            canonicalHash,
            claimsSnapshot: snapshot,
            createdBy: user.email,
          })
          .returning();

        await appendAuditEntry(tx, {
          orgId: user.orgId,
          projectId: id,
          action: 'BASELINE_VERSION_CREATED',
          actor: user.email,
          entityType: 'baseline_version',
          entityId: next.id,
          metadata: {
            baselineId,
            parentVersionId: prev.id,
            versionNumber: next.versionNumber,
            canonicalHash,
          },
        });

        return next;
      });

      if (!version) throw createError(404, 'NOT_FOUND', 'Baseline not found.');
      return reply.status(201).send(version);
    }
  );

  app.get(
    '/v1/projects/:id/baselines/:baselineId/diff',
    {
      schema: {
        params: z.object({ id: z.string().uuid(), baselineId: z.string().uuid() }),
        querystring: z.object({ from: z.string().uuid(), to: z.string().uuid() }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      const { id, baselineId } = req.params as { id: string; baselineId: string };
      const { from, to } = req.query as { from: string; to: string };

      const diff = await withOrgTx(db, user.orgId, async (tx) => {
        const [fromVer] = await tx
          .select()
          .from(baselineVersions)
          .where(and(eq(baselineVersions.id, from), eq(baselineVersions.baselineId, baselineId), eq(baselineVersions.projectId, id)))
          .limit(1);
        const [toVer] = await tx
          .select()
          .from(baselineVersions)
          .where(and(eq(baselineVersions.id, to), eq(baselineVersions.baselineId, baselineId), eq(baselineVersions.projectId, id)))
          .limit(1);
        if (!fromVer || !toVer) return null;

        const computed = computeSemanticDiff({
          fromClaims: fromVer.claimsSnapshot as ClaimView[],
          toClaims: toVer.claimsSnapshot as ClaimView[],
        });
        return {
          fromVersionId: fromVer.id,
          fromVersionNumber: fromVer.versionNumber,
          fromHash: fromVer.canonicalHash,
          toVersionId: toVer.id,
          toVersionNumber: toVer.versionNumber,
          toHash: toVer.canonicalHash,
          ...computed,
        };
      });

      if (!diff) throw createError(404, 'NOT_FOUND', 'One or both baseline versions not found.');
      return diff;
    }
  );

  // --- 5.3 Claim-level Comments ---
  app.post(
    '/v1/projects/:id/claims/:claimId/comments',
    {
      schema: {
        params: z.object({ id: z.string().uuid(), claimId: z.string().uuid() }),
        body: CreateCommentRequestSchema,
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasPermission(user.role, 'comment:write')) {
        throw createError(403, 'FORBIDDEN', 'Viewers cannot create comments.');
      }
      const { id, claimId } = req.params as { id: string; claimId: string };
      const { body, baselineVersionId } = req.body as { body: string; baselineVersionId?: string };

      const comment = await withOrgTx(db, user.orgId, async (tx) => {
        const [claimRow] = await tx
          .select({ id: claims.id })
          .from(claims)
          .where(and(eq(claims.id, claimId), eq(claims.projectId, id)))
          .limit(1);
        if (!claimRow) return null;
        const [row] = await tx
          .insert(claimComments)
          .values({
            orgId: user.orgId,
            projectId: id,
            claimId,
            baselineVersionId: baselineVersionId ?? null,
            authorEmail: user.email,
            authorRole: user.role,
            body,
          })
          .returning();
        return row;
      });
      if (!comment) throw createError(404, 'NOT_FOUND', 'Claim not found in project.');
      return reply.status(201).send(comment);
    }
  );

  app.get(
    '/v1/projects/:id/claims/:claimId/comments',
    { schema: { params: z.object({ id: z.string().uuid(), claimId: z.string().uuid() }) } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      const { id, claimId } = req.params as { id: string; claimId: string };
      return withOrgTx(db, user.orgId, (tx) =>
        tx
          .select()
          .from(claimComments)
          .where(and(eq(claimComments.projectId, id), eq(claimComments.claimId, claimId)))
          .orderBy(asc(claimComments.createdAt))
      );
    }
  );

  app.delete(
    '/v1/projects/:id/comments/:commentId',
    { schema: { params: z.object({ id: z.string().uuid(), commentId: z.string().uuid() }) } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasPermission(user.role, 'comment:delete')) {
        throw createError(403, 'FORBIDDEN', 'Only owners may delete comments.');
      }
      const { id, commentId } = req.params as { id: string; commentId: string };
      const deleted = await withOrgTx(db, user.orgId, async (tx) => {
        const [row] = await tx
          .delete(claimComments)
          .where(and(eq(claimComments.id, commentId), eq(claimComments.projectId, id)))
          .returning();
        return row;
      });
      if (!deleted) throw createError(404, 'NOT_FOUND', 'Comment not found.');
      return { ok: true };
    }
  );

  // --- 5.4 Secure Share Links (hashed tokens only) & Revocation ---
  app.post(
    '/v1/projects/:id/share-links',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: CreateShareLinkRequestSchema,
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasPermission(user.role, 'share:create')) {
        throw createError(403, 'FORBIDDEN', 'Only owners may create share links.');
      }
      const { id } = req.params as { id: string };
      const { baselineVersionId, clientEmail, expiresInHours } = req.body as {
        baselineVersionId: string;
        clientEmail?: string;
        expiresInHours: number;
      };

      const rawToken = generateShareToken();
      const tokenHash = hashSecretToken(rawToken);
      const expiresAt = new Date(Date.now() + expiresInHours * 3_600_000);

      const link = await withOrgTx(db, user.orgId, async (tx) => {
        const [ver] = await tx
          .select()
          .from(baselineVersions)
          .where(and(eq(baselineVersions.id, baselineVersionId), eq(baselineVersions.projectId, id)))
          .limit(1);
        if (!ver) return null;

        const [created] = await tx
          .insert(shareLinks)
          .values({
            orgId: user.orgId,
            projectId: id,
            baselineVersionId,
            tokenHash,
            clientEmail: clientEmail ?? null,
            expiresAt,
            createdBy: user.email,
          })
          .returning();

        await enqueueOutboxEvent(tx, {
          orgId: user.orgId,
          projectId: id,
          eventType: 'SHARE_LINK_CREATED',
          recipientEmail: clientEmail ?? null,
          payload: { shareLinkId: created.id, baselineVersionId },
          idempotencyKey: `share:${created.id}`,
        });

        await appendAuditEntry(tx, {
          orgId: user.orgId,
          projectId: id,
          action: 'SHARE_LINK_CREATED',
          actor: user.email,
          entityType: 'share_link',
          entityId: created.id,
          metadata: { baselineVersionId, expiresAt: expiresAt.toISOString() },
        });

        return created;
      });

      if (!link) throw createError(404, 'NOT_FOUND', 'Baseline version not found.');
      // Raw token returned ONLY once on creation; only token_hash is stored in DB
      return reply.status(201).send({
        id: link.id,
        token: rawToken,
        baselineVersionId: link.baselineVersionId,
        expiresAt: link.expiresAt.toISOString(),
        portalPath: `/portal/${rawToken}`,
      });
    }
  );

  app.post(
    '/v1/projects/:id/share-links/:linkId/revoke',
    { schema: { params: z.object({ id: z.string().uuid(), linkId: z.string().uuid() }) } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasPermission(user.role, 'share:revoke')) {
        throw createError(403, 'FORBIDDEN', 'Only owners may revoke share links.');
      }
      const { id, linkId } = req.params as { id: string; linkId: string };

      const revoked = await withOrgTx(db, user.orgId, async (tx) => {
        const [row] = await tx
          .update(shareLinks)
          .set({ revokedAt: new Date() })
          .where(and(eq(shareLinks.id, linkId), eq(shareLinks.projectId, id)))
          .returning();
        if (!row) return null;

        await appendAuditEntry(tx, {
          orgId: user.orgId,
          projectId: id,
          action: 'SHARE_LINK_REVOKED',
          actor: user.email,
          entityType: 'share_link',
          entityId: row.id,
        });
        return row;
      });
      if (!revoked) throw createError(404, 'NOT_FOUND', 'Share link not found.');
      return { id: revoked.id, revokedAt: revoked.revokedAt?.toISOString() };
    }
  );

  // --- 5.6 Account-Free Client Portal & 5.7 Version-Bound Approval ---
  app.get(
    '/v1/portal/:token',
    { schema: { params: z.object({ token: z.string().min(16) }) } },
    async (req: FastifyRequest) => {
      const { token } = req.params as { token: string };
      const link = await resolveShareLinkByRawToken(lookupDb, token, createError);

      return withOrgTx(db, link.orgId, async (tx) => {
        const [proj] = await tx
          .select({ id: projects.id, name: projects.name, templateHint: projects.templateHint })
          .from(projects)
          .where(eq(projects.id, link.projectId))
          .limit(1);
        const [ver] = await tx
          .select({
            id: baselineVersions.id,
            versionNumber: baselineVersions.versionNumber,
            canonicalHash: baselineVersions.canonicalHash,
            claimsSnapshot: baselineVersions.claimsSnapshot,
            createdAt: baselineVersions.createdAt,
          })
          .from(baselineVersions)
          .where(eq(baselineVersions.id, link.baselineVersionId))
          .limit(1);
        const questions = await tx
          .select({
            id: projectQuestions.id,
            questionText: projectQuestions.questionText,
            questionType: projectQuestions.questionType,
            suggestedOptions: projectQuestions.suggestedOptions,
            rankOrder: projectQuestions.rankOrder,
            status: projectQuestions.status,
          })
          .from(projectQuestions)
          .where(eq(projectQuestions.projectId, link.projectId))
          .orderBy(asc(projectQuestions.rankOrder));
        const existingApprovals = await tx
          .select({
            approverEmail: approvals.approverEmail,
            versionHash: approvals.versionHash,
            approvedAt: approvals.approvedAt,
          })
          .from(approvals)
          .where(eq(approvals.baselineVersionId, link.baselineVersionId));

        return {
          project: proj,
          version: ver,
          questions,
          approvals: existingApprovals,
          expiresAt: link.expiresAt.toISOString(),
        };
      });
    }
  );

  app.post(
    '/v1/portal/:token/request-code',
    {
      schema: {
        params: z.object({ token: z.string().min(16) }),
        body: z.object({ email: z.string().email() }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const { token } = req.params as { token: string };
      const { email } = req.body as { email: string };
      const link = await resolveShareLinkByRawToken(lookupDb, token, createError);
      const code = generateVerificationCode();
      const codeHash = hashSecretToken(code);
      const expiresAt = new Date(Date.now() + 15 * 60_000);

      await withOrgTx(db, link.orgId, async (tx) => {
        await tx.insert(verificationCodes).values({
          orgId: link.orgId,
          shareLinkId: link.id,
          email,
          codeHash,
          expiresAt,
        });
        await enqueueOutboxEvent(tx, {
          orgId: link.orgId,
          projectId: link.projectId,
          eventType: 'APPROVAL_VERIFICATION_CODE',
          recipientEmail: email,
          payload: { shareLinkId: link.id },
          idempotencyKey: `verify:${link.id}:${codeHash.slice(0, 12)}`,
        });
      });

      // Return code only in non-production test/dev environments when no email provider is set
      const exposeDevCode = process.env.NODE_ENV !== 'production' && !process.env.EMAIL_PROVIDER_URL;
      return reply.status(201).send({
        sent: true,
        expiresAt: expiresAt.toISOString(),
        ...(exposeDevCode ? { devVerificationCode: code } : {}),
      });
    }
  );

  app.post(
    '/v1/portal/:token/answers',
    {
      schema: {
        params: z.object({ token: z.string().min(16) }),
        body: PortalAnswerSubmissionSchema,
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const { token } = req.params as { token: string };
      const { answers } = req.body as z.infer<typeof PortalAnswerSubmissionSchema>;
      const link = await resolveShareLinkByRawToken(lookupDb, token, createError);

      const saved = await withOrgTx(db, link.orgId, async (tx) => {
        const rows = [];
        for (const a of answers) {
          const [row] = await tx
            .insert(clientPortalSubmissions)
            .values({
              orgId: link.orgId,
              projectId: link.projectId,
              shareLinkId: link.id,
              questionId: a.questionId,
              choice: a.choice,
              answerText: a.answerText ?? null,
              context: a.context ?? null,
              reviewStatus: 'PENDING_REVIEW',
            })
            .onConflictDoNothing()
            .returning();
          if (row) rows.push(row);
        }

        await enqueueOutboxEvent(tx, {
          orgId: link.orgId,
          projectId: link.projectId,
          eventType: 'CLIENT_ANSWERS_SUBMITTED',
          payload: { shareLinkId: link.id, count: rows.length },
          idempotencyKey: `portal-ans:${link.id}:${rows.length}:${Date.now()}`,
        });

        await appendAuditEntry(tx, {
          orgId: link.orgId,
          projectId: link.projectId,
          action: 'CLIENT_ANSWERS_SUBMITTED',
          actor: link.clientEmail ?? 'external_client',
          entityType: 'share_link',
          entityId: link.id,
          metadata: { submittedCount: rows.length },
        });
        return rows;
      });

      return reply.status(201).send({ submitted: saved.length, items: saved });
    }
  );

  app.post(
    '/v1/portal/:token/approve',
    {
      schema: {
        params: z.object({ token: z.string().min(16) }),
        body: ApproveBaselineRequestSchema,
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const { token } = req.params as { token: string };
      const body = req.body as z.infer<typeof ApproveBaselineRequestSchema>;
      const link = await resolveShareLinkByRawToken(lookupDb, token, createError);

      if (body.versionId !== link.baselineVersionId) {
        throw createError(409, 'STALE_VERSION', 'Approval does not match the shared baseline version.');
      }

      const approval = await withOrgTx(db, link.orgId, async (tx) => {
        const [ver] = await tx
          .select()
          .from(baselineVersions)
          .where(eq(baselineVersions.id, body.versionId))
          .limit(1);
        if (!ver) throw createError(404, 'NOT_FOUND', 'Baseline version not found.');

        // Verify exact canonical hash integrity
        const recomputedHash = computeBaselineHash(ver.claimsSnapshot as ClaimView[]);
        if (ver.canonicalHash !== body.versionHash || recomputedHash !== body.versionHash) {
          throw createError(409, 'VERSION_HASH_MISMATCH', 'Baseline version hash does not match.');
        }

        // Verify single-use, non-expired, rate-limited verification code
        const codeRows = await tx
          .select()
          .from(verificationCodes)
          .where(
            and(
              eq(verificationCodes.shareLinkId, link.id),
              eq(verificationCodes.email, body.approverEmail),
              isNull(verificationCodes.usedAt)
            )
          )
          .orderBy(desc(verificationCodes.createdAt))
          .limit(1);

        const codeRow = codeRows[0];
        if (!codeRow) {
          throw createError(403, 'CODE_REQUIRED', 'No active verification code found for this email.');
        }
        if (codeRow.expiresAt.getTime() <= Date.now()) {
          throw createError(403, 'CODE_EXPIRED', 'Verification code has expired.');
        }
        if (codeRow.attempts >= MAX_VERIFY_ATTEMPTS) {
          throw createError(429, 'TOO_MANY_ATTEMPTS', 'Verification code attempt limit exceeded.');
        }

        const ok = verifySecretTokenHash(body.verificationCode, codeRow.codeHash);
        await tx
          .update(verificationCodes)
          .set({
            attempts: codeRow.attempts + 1,
            ...(ok ? { usedAt: new Date() } : {}),
          })
          .where(eq(verificationCodes.id, codeRow.id));

        if (!ok) {
          throw createError(403, 'INVALID_CODE', 'Verification code is invalid.');
        }

        const [existingApproval] = await tx
          .select()
          .from(approvals)
          .where(
            and(
              eq(approvals.baselineVersionId, ver.id),
              eq(approvals.versionHash, body.versionHash),
              eq(approvals.approverEmail, body.approverEmail)
            )
          )
          .limit(1);
        if (existingApproval) {
          throw createError(409, 'ALREADY_APPROVED', 'This version has already been approved by this email.');
        }

        const [created] = await tx
          .insert(approvals)
          .values({
            orgId: link.orgId,
            projectId: link.projectId,
            baselineVersionId: ver.id,
            versionHash: ver.canonicalHash,
            approverEmail: body.approverEmail,
            approverName: body.approverName,
            verificationCodeId: codeRow.id,
          })
          .returning();

        await enqueueOutboxEvent(tx, {
          orgId: link.orgId,
          projectId: link.projectId,
          eventType: 'BASELINE_APPROVED',
          payload: { approvalId: created.id, versionId: ver.id, versionHash: ver.canonicalHash },
          idempotencyKey: `approval:${created.id}`,
        });

        await appendAuditEntry(tx, {
          orgId: link.orgId,
          projectId: link.projectId,
          action: 'BASELINE_APPROVED',
          actor: body.approverEmail,
          entityType: 'approval',
          entityId: created.id,
          metadata: { versionId: ver.id, versionHash: ver.canonicalHash },
        });

        return created;
      });

      return reply.status(201).send(approval);
    }
  );

  // External client post-approval change request -> Change Inbox
  app.post(
    '/v1/portal/:token/change-request',
    {
      schema: {
        params: z.object({ token: z.string().min(16) }),
        body: z.object({
          requestText: z.string().trim().min(5).max(5000),
          submittedBy: z.string().trim().max(120).optional(),
        }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const { token } = req.params as { token: string };
      const { requestText, submittedBy } = req.body as { requestText: string; submittedBy?: string };
      const link = await resolveShareLinkByRawToken(lookupDb, token, createError);

      const item = await withOrgTx(db, link.orgId, async (tx) => {
        const [ver] = await tx
          .select()
          .from(baselineVersions)
          .where(eq(baselineVersions.id, link.baselineVersionId))
          .limit(1);
        const approvedClaims = (ver?.claimsSnapshot as ClaimView[]) ?? [];
        const classified = classifyIncomingRequest({ requestText, approvedClaims });

        const [created] = await tx
          .insert(changeInboxItems)
          .values({
            orgId: link.orgId,
            projectId: link.projectId,
            baselineVersionId: link.baselineVersionId,
            requestText,
            submittedBy: submittedBy ?? link.clientEmail ?? 'external_client',
            suggestedClassification: classified.classification,
            explanation: classified.explanation,
            evidenceClaimIds: classified.evidenceClaimIds,
            evidenceQuotes: classified.evidenceQuotes,
            abstained: classified.abstained,
            reviewStatus: 'PENDING_REVIEW',
          })
          .returning();

        await enqueueOutboxEvent(tx, {
          orgId: link.orgId,
          projectId: link.projectId,
          eventType: 'CHANGE_REQUEST_SUBMITTED',
          payload: { inboxItemId: created.id },
          idempotencyKey: `inbox:${created.id}`,
        });

        await appendAuditEntry(tx, {
          orgId: link.orgId,
          projectId: link.projectId,
          action: 'CHANGE_INBOX_ITEM_CREATED',
          actor: submittedBy ?? link.clientEmail ?? 'external_client',
          entityType: 'change_inbox_item',
          entityId: created.id,
          metadata: { suggestedClassification: classified.classification },
        });
        return created;
      });

      return reply.status(201).send(item);
    }
  );

  // --- 5.8 Audit Chain Read & Verify ---
  app.get(
    '/v1/projects/:id/audit',
    { schema: { params: z.object({ id: z.string().uuid() }) } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      if (!hasPermission(user.role, 'audit:read')) {
        throw createError(403, 'FORBIDDEN', 'Insufficient permissions.');
      }
      const { id } = req.params as { id: string };
      return withOrgTx(db, user.orgId, (tx) =>
        tx
          .select()
          .from(auditChain)
          .where(eq(auditChain.projectId, id))
          .orderBy(asc(auditChain.seq))
      );
    }
  );

  app.get(
    '/v1/projects/:id/audit/verify',
    { schema: { params: z.object({ id: z.string().uuid() }) } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      const rows = await withOrgTx(db, user.orgId, (tx) =>
        tx.select().from(auditChain).orderBy(asc(auditChain.seq))
      );
      const verification = verifyAuditChain(
        rows.map((r) => ({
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
      );
      return { totalEntries: rows.length, ...verification };
    }
  );

  // --- 5.9 Change Inbox, Classification, Human Override, & Metrics ---
  app.get(
    '/v1/projects/:id/change-inbox',
    { schema: { params: z.object({ id: z.string().uuid() }) } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      const { id } = req.params as { id: string };
      return withOrgTx(db, user.orgId, async (tx) => {
        const items = await tx
          .select()
          .from(changeInboxItems)
          .where(eq(changeInboxItems.projectId, id))
          .orderBy(desc(changeInboxItems.createdAt));
        const formalRequests = await tx
          .select()
          .from(changeRequests)
          .where(eq(changeRequests.projectId, id))
          .orderBy(desc(changeRequests.createdAt));
        return { items, changeRequests: formalRequests };
      });
    }
  );

  app.post(
    '/v1/projects/:id/change-inbox',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: z.object({
          requestText: z.string().trim().min(5).max(5000),
          baselineVersionId: z.string().uuid().optional(),
        }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasPermission(user.role, 'change:classify')) {
        throw createError(403, 'FORBIDDEN', 'Insufficient permissions.');
      }
      const { id } = req.params as { id: string };
      const { requestText, baselineVersionId } = req.body as {
        requestText: string;
        baselineVersionId?: string;
      };

      const item = await withOrgTx(db, user.orgId, async (tx) => {
        let verRow;
        if (baselineVersionId) {
          [verRow] = await tx
            .select()
            .from(baselineVersions)
            .where(and(eq(baselineVersions.id, baselineVersionId), eq(baselineVersions.projectId, id)))
            .limit(1);
        } else {
          [verRow] = await tx
            .select()
            .from(baselineVersions)
            .where(eq(baselineVersions.projectId, id))
            .orderBy(desc(baselineVersions.versionNumber))
            .limit(1);
        }
        const approvedClaims = (verRow?.claimsSnapshot as ClaimView[]) ?? [];
        const classified = classifyIncomingRequest({ requestText, approvedClaims });

        const [created] = await tx
          .insert(changeInboxItems)
          .values({
            orgId: user.orgId,
            projectId: id,
            baselineVersionId: verRow?.id ?? null,
            requestText,
            submittedBy: user.email,
            suggestedClassification: classified.classification,
            explanation: classified.explanation,
            evidenceClaimIds: classified.evidenceClaimIds,
            evidenceQuotes: classified.evidenceQuotes,
            abstained: classified.abstained,
            reviewStatus: 'PENDING_REVIEW',
          })
          .returning();

        await appendAuditEntry(tx, {
          orgId: user.orgId,
          projectId: id,
          action: 'CHANGE_CLASSIFIED',
          actor: user.email,
          entityType: 'change_inbox_item',
          entityId: created.id,
          metadata: { suggestedClassification: classified.classification },
        });
        return created;
      });
      return reply.status(201).send(item);
    }
  );

  app.post(
    '/v1/projects/:id/change-inbox/:itemId/review',
    {
      schema: {
        params: z.object({ id: z.string().uuid(), itemId: z.string().uuid() }),
        body: z.object({
          finalClassification: ChangeClassificationSchema,
          decision: z.enum(['ACCEPTED', 'REJECTED']),
          reviewNote: z.string().trim().max(1000).optional(),
        }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasPermission(user.role, 'change:review')) {
        throw createError(403, 'FORBIDDEN', 'Insufficient permissions to review changes.');
      }
      const { id, itemId } = req.params as { id: string; itemId: string };
      const body = req.body as {
        finalClassification: ChangeClassification;
        decision: 'ACCEPTED' | 'REJECTED';
        reviewNote?: string;
      };

      const reviewed = await withOrgTx(db, user.orgId, async (tx) => {
        const [existing] = await tx
          .select()
          .from(changeInboxItems)
          .where(and(eq(changeInboxItems.id, itemId), eq(changeInboxItems.projectId, id)))
          .limit(1);
        if (!existing) return null;

        const [updated] = await tx
          .update(changeInboxItems)
          .set({
            finalClassification: body.finalClassification,
            reviewStatus: body.decision,
            reviewedBy: user.email,
            reviewNote: body.reviewNote ?? null,
            reviewedAt: new Date(),
          })
          .where(eq(changeInboxItems.id, itemId))
          .returning();

        let createdCR = null;
        if (
          body.decision === 'ACCEPTED' &&
          (body.finalClassification === 'SCOPE_CHANGE' || body.finalClassification === 'NEW_REQUEST')
        ) {
          const [cr] = await tx
            .insert(changeRequests)
            .values({
              orgId: user.orgId,
              projectId: id,
              inboxItemId: itemId,
              classification: body.finalClassification,
              title: existing.requestText.slice(0, 100),
              description: existing.requestText,
              status: 'OPEN',
              createdBy: user.email,
            })
            .returning();
          createdCR = cr;
        }

        await appendAuditEntry(tx, {
          orgId: user.orgId,
          projectId: id,
          action: 'CHANGE_REVIEWED',
          actor: user.email,
          entityType: 'change_inbox_item',
          entityId: itemId,
          metadata: {
            suggested: existing.suggestedClassification,
            final: body.finalClassification,
            decision: body.decision,
            changeRequestId: createdCR?.id ?? null,
          },
        });

        return { item: updated, changeRequest: createdCR };
      });
      if (!reviewed) throw createError(404, 'NOT_FOUND', 'Change inbox item not found.');
      return reviewed;
    }
  );

  app.get(
    '/v1/projects/:id/change-inbox/metrics',
    { schema: { params: z.object({ id: z.string().uuid() }) } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      const { id } = req.params as { id: string };
      return withOrgTx(db, user.orgId, async (tx) => {
        const rows = await tx
          .select()
          .from(changeInboxItems)
          .where(eq(changeInboxItems.projectId, id));
        const byClassification: Record<string, number> = {
          IN_SCOPE: 0,
          SCOPE_CHANGE: 0,
          NEW_REQUEST: 0,
          UNCLEAR: 0,
        };
        let overrides = 0;
        let accepted = 0;
        let rejected = 0;
        for (const r of rows) {
          const cls = r.finalClassification ?? r.suggestedClassification;
          byClassification[cls] = (byClassification[cls] ?? 0) + 1;
          if (r.finalClassification && r.finalClassification !== r.suggestedClassification) overrides += 1;
          if (r.reviewStatus === 'ACCEPTED') accepted += 1;
          if (r.reviewStatus === 'REJECTED') rejected += 1;
        }
        return {
          totalRequests: rows.length,
          byClassification,
          humanOverrideCount: overrides,
          unclearCount: byClassification.UNCLEAR,
          acceptedChangeRequests: accepted,
          rejectedChangeRequests: rejected,
        };
      });
    }
  );

  // --- 5.11 "Was This Included?" Scope Search ---
  app.post(
    '/v1/projects/:id/scope-search',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: z.object({ question: z.string().trim().min(3).max(500) }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      const { id } = req.params as { id: string };
      const { question } = req.body as { question: string };

      return withOrgTx(db, user.orgId, async (tx) => {
        const latestApproved = await tx
          .select({
            version: baselineVersions,
          })
          .from(approvals)
          .innerJoin(baselineVersions, eq(approvals.baselineVersionId, baselineVersions.id))
          .where(eq(approvals.projectId, id))
          .orderBy(desc(approvals.approvedAt))
          .limit(1);

        const ver = latestApproved[0]?.version ?? null;
        const approvedClaims = ver ? (ver.claimsSnapshot as ClaimView[]) : [];

        return searchApprovedScope({
          question,
          approvedClaims,
          baselineVersionId: ver?.id ?? null,
          baselineVersionNumber: ver?.versionNumber ?? null,
          baselineHash: ver?.canonicalHash ?? null,
        });
      });
    }
  );

  // Suppress unused import lint if sql is not referenced directly
  void sql;
}
