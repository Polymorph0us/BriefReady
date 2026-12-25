import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { FastifyReply, FastifyRequest } from 'fastify';
import { PgBoss } from 'pg-boss';
import { z } from 'zod';
import {
  ClaimView,
  ClaimViewState,
  ConflictRecord,
  ConflictStatusSchema,
  PlaybookRuleSchema,
  ProjectDto,
  ProjectQuestion,
  QuestionStatusSchema,
  ReplyChangeProposal,
  SpeakerRoleSchema,
} from '@briefready/contracts';
import {
  detectConflictsAgainstClaims,
  exportProjectAsDocx,
  exportProjectAsJson,
  exportProjectAsMarkdown,
  exportProjectAsPrintHtml,
  generateReplyProposals,
  parseConversationThread,
  planClarificationQuestions,
  redactSensitiveText,
  runAnalysisPipeline,
} from '@briefready/core';
import { hasRequiredRole } from './auth';
import { DbClient, withOrgTx } from './db/client';
import {
  claims,
  conflicts,
  correctionCaptures,
  evidence,
  playbooks,
  playbookVersions,
  projectQuestions,
  projects,
  questionAnswers,
  replyProposals,
  sources,
  threadMessages,
} from './db/schema';

export interface Phase4Deps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  app: any;
  db: DbClient;
  boss?: PgBoss;
  authenticate: (req: FastifyRequest, reply: FastifyReply, requireCsrf?: boolean) => Promise<void>;
  createError: (statusCode: number, code: string, message: string) => Error;
}

function mapStateToView(rawState: string): ClaimViewState {
  if (rawState === 'Unclear') return 'Unresolved';
  if (
    rawState === 'Confirmed' ||
    rawState === 'Proposed' ||
    rawState === 'Conflicting' ||
    rawState === 'Unresolved' ||
    rawState === 'Rejected' ||
    rawState === 'Missing' ||
    rawState === 'Excluded'
  ) {
    return rawState;
  }
  return 'Unresolved';
}

async function loadProjectWorkspaceData(tx: DbClient, projectId: string) {
  const [proj] = await tx.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!proj) return null;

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

  const conflictRows = await tx
    .select()
    .from(conflicts)
    .where(eq(conflicts.projectId, projectId))
    .orderBy(asc(conflicts.createdAt));

  const questionRows = await tx
    .select()
    .from(projectQuestions)
    .where(eq(projectQuestions.projectId, projectId))
    .orderBy(asc(projectQuestions.rankOrder), asc(projectQuestions.createdAt));

  const msgRows = await tx
    .select()
    .from(threadMessages)
    .where(eq(threadMessages.projectId, projectId))
    .orderBy(asc(threadMessages.messageOrder), asc(threadMessages.createdAt));

  const proposalRows = await tx
    .select()
    .from(replyProposals)
    .where(eq(replyProposals.projectId, projectId))
    .orderBy(desc(replyProposals.createdAt));

  const evByClaim = new Map<string, typeof evRows>();
  for (const ev of evRows) {
    const arr = evByClaim.get(ev.claimId) ?? [];
    arr.push(ev);
    evByClaim.set(ev.claimId, arr);
  }

  const claimViews: ClaimView[] = claimRows.map((c) => ({
    id: c.id,
    projectId: c.projectId,
    slotId: c.slotId,
    title: c.title,
    category: c.category as ClaimView['category'],
    state: mapStateToView(c.state),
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
    conflictIds: conflictRows
      .filter((cf) => cf.claimAId === c.id || cf.claimBId === c.id)
      .map((cf) => cf.id),
    questionIds: questionRows
      .filter((q) => ((q.relatedClaimIds as string[]) ?? []).includes(c.id))
      .map((q) => q.id),
    userDecision: (c.userDecision as ClaimView['userDecision']) ?? null,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
    version: c.version,
  }));

  const conflictDtos: ConflictRecord[] = conflictRows.map((cf) => ({
    id: cf.id,
    projectId: cf.projectId,
    slotId: cf.slotId,
    comparisonType: cf.comparisonType as 'typed' | 'semantic',
    status: cf.status as ConflictRecord['status'],
    reason: cf.reason,
    claimAId: cf.claimAId,
    claimBId: cf.claimBId,
    evidenceAQuote: cf.evidenceAQuote,
    evidenceBQuote: cf.evidenceBQuote,
    resolutionNote: cf.resolutionNote,
    resolvedBy: cf.resolvedBy,
    resolvedAt: cf.resolvedAt?.toISOString() ?? null,
    createdAt: cf.createdAt.toISOString(),
  }));

  const questionDtos: ProjectQuestion[] = questionRows.map((q) => ({
    id: q.id,
    projectId: q.projectId,
    relatedClaimIds: (q.relatedClaimIds as string[]) ?? [],
    relatedConflictIds: (q.relatedConflictIds as string[]) ?? [],
    questionText: q.questionText,
    questionType: q.questionType as ProjectQuestion['questionType'],
    priority: q.priority as ProjectQuestion['priority'],
    blockingImpact: q.blockingImpact,
    suggestedOptions: (q.suggestedOptions as ProjectQuestion['suggestedOptions']) ?? [],
    requiredClarification: q.requiredClarification,
    status: q.status as ProjectQuestion['status'],
    orderingReason: q.orderingReason,
    rankOrder: q.rankOrder,
    answerId: null,
    createdAt: q.createdAt.toISOString(),
  }));

  const proposalDtos: ReplyChangeProposal[] = proposalRows.map((p) => ({
    id: p.id,
    projectId: p.projectId,
    replySourceId: p.replySourceId,
    questionId: p.questionId,
    targetClaimId: p.targetClaimId,
    slotId: p.slotId,
    previousValue: p.previousValue,
    proposedValue: p.proposedValue,
    changeType: p.changeType as ReplyChangeProposal['changeType'],
    supportingQuote: p.supportingQuote,
    quoteStart: p.quoteStart,
    quoteEnd: p.quoteEnd,
    explanation: p.explanation,
    validationResult: (p.validationResult as ReplyChangeProposal['validationResult']) ?? {
      supported: true,
      reasons: [],
    },
    status: p.status as ReplyChangeProposal['status'],
    decidedBy: p.decidedBy,
    decidedAt: p.decidedAt?.toISOString() ?? null,
    createdAt: p.createdAt.toISOString(),
  }));

  const projectDto: ProjectDto = {
    id: proj.id,
    orgId: proj.orgId,
    name: proj.name,
    description: proj.description,
    templateHint: proj.templateHint as ProjectDto['templateHint'],
    version: proj.version,
    createdAt: proj.createdAt.toISOString(),
    updatedAt: proj.updatedAt.toISOString(),
  };

  return {
    project: projectDto,
    playbookVersionId: proj.playbookVersionId ?? null,
    claims: claimViews,
    conflicts: conflictDtos,
    questions: questionDtos,
    messages: msgRows.map((m) => ({
      id: m.id,
      projectId: m.projectId,
      sourceId: m.sourceId,
      messageOrder: m.messageOrder,
      speakerName: m.speakerName,
      speakerRole: m.speakerRole,
      inferredRole: m.inferredRole,
      sentAtRaw: m.sentAtRaw,
      content: m.content,
      createdAt: m.createdAt.toISOString(),
    })),
    proposals: proposalDtos,
  };
}

export function registerPhase4Routes(deps: Phase4Deps): void {
  const { app, db, authenticate, createError } = deps;

  // 4.3 Unified Workspace view
  app.get(
    '/v1/projects/:id/workspace',
    { schema: { params: z.object({ id: z.string().uuid() }) } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      const { id } = req.params as { id: string };
      const data = await withOrgTx(db, user.orgId, (tx) => loadProjectWorkspaceData(tx, id));
      if (!data) throw createError(404, 'NOT_FOUND', 'Project not found.');
      return data;
    }
  );

  // 4.1 Thread Input & Parsing
  app.post(
    '/v1/projects/:id/threads',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: z.object({ rawThread: z.string().trim().min(10).max(10_000) }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasRequiredRole(user.role, ['owner', 'admin', 'member'])) {
        throw createError(403, 'FORBIDDEN', 'Insufficient role.');
      }
      const { id } = req.params as { id: string };
      const { rawThread } = req.body as { rawThread: string };

      const parsedMsgs = parseConversationThread(rawThread);
      const pipelineRes = await runAnalysisPipeline({
        sourceId: 'thread-temp',
        text: rawThread,
        vagueTermFilter: 'auto',
      });

      const result = await withOrgTx(db, user.orgId, async (tx) => {
        const [proj] = await tx.select().from(projects).where(eq(projects.id, id)).limit(1);
        if (!proj) throw createError(404, 'NOT_FOUND', 'Project not found.');

        const [src] = await tx
          .insert(sources)
          .values({
            orgId: user.orgId,
            projectId: proj.id,
            provenance: 'request',
            text: rawThread,
          })
          .returning();

        for (const msg of parsedMsgs) {
          await tx.insert(threadMessages).values({
            orgId: user.orgId,
            projectId: proj.id,
            sourceId: src.id,
            messageOrder: msg.messageOrder,
            speakerName: msg.speakerName,
            speakerRole: msg.speakerRole,
            inferredRole: msg.inferredRole,
            sentAtRaw: msg.sentAtRaw,
            content: msg.content,
          });
        }

        // Persist extracted claims as Proposed/Unresolved/Missing (never auto-confirming from thread parser alone unless verified)
        const allItems = [
          ...pipelineRes.mapSlots.mappedClaims,
          ...pipelineRes.detectConflicts.conflicts,
        ];
        for (const item of allItems) {
          const initialState =
            item.state === 'Confirmed'
              ? 'Confirmed'
              : item.state === 'Conflicting'
                ? 'Conflicting'
                : item.state === 'Missing'
                  ? 'Missing'
                  : 'Proposed';
          const [claimRow] = await tx
            .insert(claims)
            .values({
              orgId: user.orgId,
              projectId: proj.id,
              slotId: item.slotId,
              title: item.title,
              category: item.category,
              state: initialState,
              provenance: 'request',
              verificationResult: {
                supportChecksPassed: item.supportChecksPassed,
                entailmentVerified: item.entailmentVerified,
                reasons: item.reason ? [item.reason] : [],
              },
            })
            .returning();

          if (
            item.quote &&
            item.quoteStart !== undefined &&
            item.quoteEnd !== undefined &&
            item.quoteEnd > item.quoteStart
          ) {
            await tx.insert(evidence).values({
              orgId: user.orgId,
              claimId: claimRow.id,
              sourceId: src.id,
              quote: item.quote,
              quoteStart: item.quoteStart,
              quoteEnd: item.quoteEnd,
            });
          }

          if (item.state === 'Conflicting') {
            await tx.insert(conflicts).values({
              orgId: user.orgId,
              projectId: proj.id,
              slotId: item.slotId,
              comparisonType: 'typed',
              status: 'OPEN',
              reason: item.reason ?? item.title,
              claimAId: claimRow.id,
              evidenceAQuote: item.quote ?? null,
            });
          }
        }

        await tx
          .update(projects)
          .set({ version: sql`${projects.version} + 1`, updatedAt: new Date() })
          .where(eq(projects.id, proj.id));

        return loadProjectWorkspaceData(tx, proj.id);
      });

      return reply.status(201).send(result);
    }
  );

  // 4.1 Correct speaker role
  app.patch(
    '/v1/projects/:id/thread-messages/:msgId',
    {
      schema: {
        params: z.object({ id: z.string().uuid(), msgId: z.string().uuid() }),
        body: z.object({
          speakerRole: SpeakerRoleSchema,
          speakerName: z.string().trim().min(1).max(100).optional(),
        }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasRequiredRole(user.role, ['owner', 'admin', 'member'])) {
        throw createError(403, 'FORBIDDEN', 'Insufficient role.');
      }
      const { id, msgId } = req.params as { id: string; msgId: string };
      const body = req.body as { speakerRole: 'client' | 'team' | 'unknown'; speakerName?: string };

      const updated = await withOrgTx(db, user.orgId, async (tx) => {
        const [row] = await tx
          .update(threadMessages)
          .set({
            speakerRole: body.speakerRole,
            ...(body.speakerName ? { speakerName: body.speakerName } : {}),
          })
          .where(and(eq(threadMessages.id, msgId), eq(threadMessages.projectId, id)))
          .returning();
        return row;
      });
      if (!updated) throw createError(404, 'NOT_FOUND', 'Thread message not found.');
      return updated;
    }
  );

  // 4.2 Resolve or dismiss conflict
  app.post(
    '/v1/projects/:id/conflicts/:conflictId/resolve',
    {
      schema: {
        params: z.object({ id: z.string().uuid(), conflictId: z.string().uuid() }),
        body: z.object({
          status: ConflictStatusSchema,
          resolutionNote: z.string().trim().min(1).max(500),
        }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasRequiredRole(user.role, ['owner', 'admin', 'member'])) {
        throw createError(403, 'FORBIDDEN', 'Insufficient role.');
      }
      const { id, conflictId } = req.params as { id: string; conflictId: string };
      const { status, resolutionNote } = req.body as { status: string; resolutionNote: string };

      const updated = await withOrgTx(db, user.orgId, async (tx) => {
        const [row] = await tx
          .update(conflicts)
          .set({
            status,
            resolutionNote,
            resolvedBy: user.email,
            resolvedAt: new Date(),
          })
          .where(and(eq(conflicts.id, conflictId), eq(conflicts.projectId, id)))
          .returning();
        if (!row) return null;

        if (status === 'RESOLVED' && row.claimAId) {
          await tx
            .update(claims)
            .set({
              state: 'Confirmed',
              userDecision: { action: 'conflict_resolved', decidedBy: user.email, decidedAt: new Date().toISOString() },
              updatedAt: new Date(),
            })
            .where(eq(claims.id, row.claimAId));
        }
        return row;
      });
      if (!updated) throw createError(404, 'NOT_FOUND', 'Conflict not found.');
      return updated;
    }
  );

  // 4.4 & 4.5 Plan clarification questions (max 7)
  app.post(
    '/v1/projects/:id/questions/plan',
    { schema: { params: z.object({ id: z.string().uuid() }) } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      const { id } = req.params as { id: string };

      const planned = await withOrgTx(db, user.orgId, async (tx) => {
        const ws = await loadProjectWorkspaceData(tx, id);
        if (!ws) throw createError(404, 'NOT_FOUND', 'Project not found.');

        const drafts = planClarificationQuestions({
          claims: ws.claims,
          conflicts: ws.conflicts,
          existingQuestions: ws.questions,
        });

        const inserted = [];
        for (const d of drafts) {
          const [row] = await tx
            .insert(projectQuestions)
            .values({
              orgId: user.orgId,
              projectId: id,
              questionText: d.questionText,
              questionType: d.questionType,
              priority: d.priority,
              blockingImpact: d.blockingImpact,
              suggestedOptions: d.suggestedOptions,
              requiredClarification: d.requiredClarification,
              status: 'OPEN',
              orderingReason: d.orderingReason,
              rankOrder: d.rankOrder,
              relatedClaimIds: d.relatedClaimIds,
              relatedConflictIds: d.relatedConflictIds,
            })
            .returning();
          inserted.push(row);
        }
        return inserted;
      });

      return reply.status(201).send({ questions: planned });
    }
  );

  // 4.4 Update question status / rank
  app.patch(
    '/v1/projects/:id/questions/:qId',
    {
      schema: {
        params: z.object({ id: z.string().uuid(), qId: z.string().uuid() }),
        body: z.object({
          status: QuestionStatusSchema.optional(),
          rankOrder: z.number().int().nonnegative().optional(),
        }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      const { id, qId } = req.params as { id: string; qId: string };
      const body = req.body as { status?: string; rankOrder?: number };

      const updated = await withOrgTx(db, user.orgId, async (tx) => {
        const [row] = await tx
          .update(projectQuestions)
          .set({
            ...(body.status ? { status: body.status } : {}),
            ...(body.rankOrder !== undefined ? { rankOrder: body.rankOrder } : {}),
          })
          .where(and(eq(projectQuestions.id, qId), eq(projectQuestions.projectId, id)))
          .returning();
        return row;
      });
      if (!updated) throw createError(404, 'NOT_FOUND', 'Question not found.');
      return updated;
    }
  );

  // 4.4 & 4.7 Submit answer (structured option or free-text) & link to claim
  app.post(
    '/v1/projects/:id/questions/:qId/answers',
    {
      schema: {
        params: z.object({ id: z.string().uuid(), qId: z.string().uuid() }),
        body: z.object({
          selectedOptionId: z.string().optional(),
          answerText: z.string().trim().min(1).max(2000),
          provenance: z.enum(['request', 'client_reply', 'user_note']).default('client_reply'),
        }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasRequiredRole(user.role, ['owner', 'admin', 'member'])) {
        throw createError(403, 'FORBIDDEN', 'Insufficient role.');
      }
      const { id, qId } = req.params as { id: string; qId: string };
      const body = req.body as {
        selectedOptionId?: string;
        answerText: string;
        provenance: 'request' | 'client_reply' | 'user_note';
      };

      const saved = await withOrgTx(db, user.orgId, async (tx) => {
        const [q] = await tx
          .select()
          .from(projectQuestions)
          .where(and(eq(projectQuestions.id, qId), eq(projectQuestions.projectId, id)))
          .limit(1);
        if (!q) throw createError(404, 'NOT_FOUND', 'Question not found.');

        const [ans] = await tx
          .insert(questionAnswers)
          .values({
            orgId: user.orgId,
            projectId: id,
            questionId: qId,
            selectedOptionId: body.selectedOptionId ?? null,
            answerText: body.answerText,
            provenance: body.provenance,
            createdBy: user.email,
          })
          .returning();

        await tx
          .update(projectQuestions)
          .set({ status: 'ANSWERED' })
          .where(eq(projectQuestions.id, qId));

        // Link answer to related claim: if user explicitly selected a structured option, record acceptance criteria
        const relatedIds = (q.relatedClaimIds as string[]) ?? [];
        if (relatedIds[0] && body.provenance !== 'user_note') {
          await tx
            .update(claims)
            .set({
              title: body.answerText,
              state: 'Confirmed',
              provenance: body.provenance,
              userDecision: {
                action: 'question_answered',
                decidedBy: user.email,
                decidedAt: new Date().toISOString(),
              },
              updatedAt: new Date(),
            })
            .where(eq(claims.id, relatedIds[0]));
        }

        return ans;
      });

      return reply.status(201).send(saved);
    }
  );

  // 4.6 Paste client reply -> generate ReplyChangeProposals (PENDING_REVIEW, never auto-confirmed)
  app.post(
    '/v1/projects/:id/replies',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: z.object({ replyText: z.string().trim().min(5).max(10_000) }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasRequiredRole(user.role, ['owner', 'admin', 'member'])) {
        throw createError(403, 'FORBIDDEN', 'Insufficient role.');
      }
      const { id } = req.params as { id: string };
      const { replyText } = req.body as { replyText: string };

      const result = await withOrgTx(db, user.orgId, async (tx) => {
        const ws = await loadProjectWorkspaceData(tx, id);
        if (!ws) throw createError(404, 'NOT_FOUND', 'Project not found.');

        const [replySrc] = await tx
          .insert(sources)
          .values({
            orgId: user.orgId,
            projectId: id,
            provenance: 'client_reply',
            text: replyText,
          })
          .returning();

        const proposedDeltas = generateReplyProposals({
          replySourceId: replySrc.id,
          replyText,
          existingClaims: ws.claims,
          openQuestions: ws.questions,
        });

        const insertedProposals = [];
        for (const p of proposedDeltas) {
          const [row] = await tx
            .insert(replyProposals)
            .values({
              orgId: user.orgId,
              projectId: id,
              replySourceId: replySrc.id,
              questionId: p.questionId,
              targetClaimId: p.targetClaimId,
              slotId: p.slotId,
              previousValue: p.previousValue,
              proposedValue: p.proposedValue,
              changeType: p.changeType,
              supportingQuote: p.supportingQuote,
              quoteStart: p.quoteStart,
              quoteEnd: p.quoteEnd,
              explanation: p.explanation,
              validationResult: p.validationResult,
              status: 'PENDING_REVIEW',
            })
            .returning();
          insertedProposals.push(row);
        }

        const replyConflicts = detectConflictsAgainstClaims({
          existingClaims: ws.claims,
          incomingText: replyText,
        });
        for (const cf of replyConflicts) {
          await tx.insert(conflicts).values({
            orgId: user.orgId,
            projectId: id,
            slotId: cf.slotId,
            comparisonType: cf.comparisonType,
            status: 'OPEN',
            reason: cf.reason,
            claimAId: cf.claimAId,
            claimBId: cf.claimBId,
            evidenceAQuote: cf.evidenceAQuote,
            evidenceBQuote: cf.evidenceBQuote,
          });
        }

        return { replySourceId: replySrc.id, proposals: insertedProposals, conflictsDetected: replyConflicts.length };
      });

      return reply.status(201).send(result);
    }
  );

  // 4.6 Transactional Accept / Reject / Needs-Clarification on ReplyChangeProposal
  app.post(
    '/v1/projects/:id/proposals/:proposalId/decide',
    {
      schema: {
        params: z.object({ id: z.string().uuid(), proposalId: z.string().uuid() }),
        body: z.object({
          decision: z.enum(['ACCEPTED', 'REJECTED', 'NEEDS_CLARIFICATION']),
        }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasRequiredRole(user.role, ['owner', 'admin', 'member'])) {
        throw createError(403, 'FORBIDDEN', 'Insufficient role.');
      }
      const { id, proposalId } = req.params as { id: string; proposalId: string };
      const { decision } = req.body as { decision: 'ACCEPTED' | 'REJECTED' | 'NEEDS_CLARIFICATION' };

      const decided = await withOrgTx(db, user.orgId, async (tx) => {
        const [prop] = await tx
          .select()
          .from(replyProposals)
          .where(and(eq(replyProposals.id, proposalId), eq(replyProposals.projectId, id)))
          .limit(1);
        if (!prop) throw createError(404, 'NOT_FOUND', 'Proposal not found.');
        if (prop.status !== 'PENDING_REVIEW' && prop.status !== 'NEEDS_CLARIFICATION') {
          throw createError(409, 'PROPOSAL_ALREADY_DECIDED', `Proposal already ${prop.status}.`);
        }

        const now = new Date();
        const [updatedProp] = await tx
          .update(replyProposals)
          .set({
            status: decision,
            decidedBy: user.email,
            decidedAt: now,
          })
          .where(eq(replyProposals.id, proposalId))
          .returning();

        if (decision === 'ACCEPTED') {
          const nextClaimState = prop.changeType === 'exclude' ? 'Excluded' : 'Confirmed';
          const userDecision = {
            action: 'proposal_accepted',
            decidedBy: user.email,
            decidedAt: now.toISOString(),
          };

          let claimId = prop.targetClaimId;
          if (claimId) {
            await tx
              .update(claims)
              .set({
                title: prop.proposedValue,
                state: nextClaimState,
                provenance: 'client_reply',
                userDecision,
                version: sql`${claims.version} + 1`,
                updatedAt: now,
              })
              .where(eq(claims.id, claimId));
          } else {
            const [insertedClaim] = await tx
              .insert(claims)
              .values({
                orgId: user.orgId,
                projectId: id,
                slotId: prop.slotId,
                title: prop.proposedValue,
                category: 'Feature',
                state: nextClaimState,
                provenance: 'client_reply',
                userDecision,
              })
              .returning();
            claimId = insertedClaim.id;
          }

          if (prop.quoteStart !== null && prop.quoteEnd !== null && prop.quoteEnd > prop.quoteStart) {
            await tx.insert(evidence).values({
              orgId: user.orgId,
              claimId,
              sourceId: prop.replySourceId,
              quote: prop.supportingQuote,
              quoteStart: prop.quoteStart,
              quoteEnd: prop.quoteEnd,
            });
          }

          if (prop.questionId) {
            await tx
              .update(projectQuestions)
              .set({ status: 'ANSWERED' })
              .where(eq(projectQuestions.id, prop.questionId));
          }

          await tx
            .update(projects)
            .set({ version: sql`${projects.version} + 1`, updatedAt: now })
            .where(eq(projects.id, id));
        }

        return updatedProp;
      });

      return decided;
    }
  );

  // 4.8 Team Playbooks (immutable published versions)
  app.post(
    '/v1/playbooks',
    {
      schema: {
        body: z.object({
          name: z.string().trim().min(1).max(120),
          description: z.string().max(500).optional(),
          rules: z.array(PlaybookRuleSchema).default([]),
        }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasRequiredRole(user.role, ['owner', 'admin'])) {
        throw createError(403, 'FORBIDDEN', 'Only owners/admins can create playbooks.');
      }
      const { name, description, rules } = req.body as {
        name: string;
        description?: string;
        rules: unknown[];
      };

      const created = await withOrgTx(db, user.orgId, async (tx) => {
        const [pb] = await tx
          .insert(playbooks)
          .values({ orgId: user.orgId, name, description: description ?? null })
          .returning();
        const [ver] = await tx
          .insert(playbookVersions)
          .values({ orgId: user.orgId, playbookId: pb.id, version: 1, rules })
          .returning();
        return { playbook: pb, latestVersion: ver };
      });
      return reply.status(201).send(created);
    }
  );

  app.post(
    '/v1/playbooks/:playbookId/publish',
    {
      schema: {
        params: z.object({ playbookId: z.string().uuid() }),
        body: z.object({ rules: z.array(PlaybookRuleSchema) }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasRequiredRole(user.role, ['owner', 'admin'])) {
        throw createError(403, 'FORBIDDEN', 'Only owners/admins can publish playbooks.');
      }
      const { playbookId } = req.params as { playbookId: string };
      const { rules } = req.body as { rules: unknown[] };

      const published = await withOrgTx(db, user.orgId, async (tx) => {
        const existing = await tx
          .select()
          .from(playbookVersions)
          .where(eq(playbookVersions.playbookId, playbookId))
          .orderBy(desc(playbookVersions.version))
          .limit(1);
        const nextVersion = (existing[0]?.version ?? 0) + 1;
        const [ver] = await tx
          .insert(playbookVersions)
          .values({ orgId: user.orgId, playbookId, version: nextVersion, rules })
          .returning();
        return ver;
      });
      return reply.status(201).send(published);
    }
  );

  app.post(
    '/v1/projects/:id/playbook',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: z.object({ playbookVersionId: z.string().uuid() }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      const { id } = req.params as { id: string };
      const { playbookVersionId } = req.body as { playbookVersionId: string };
      const updated = await withOrgTx(db, user.orgId, async (tx) => {
        const [row] = await tx
          .update(projects)
          .set({ playbookVersionId, updatedAt: new Date() })
          .where(eq(projects.id, id))
          .returning();
        return row;
      });
      if (!updated) throw createError(404, 'NOT_FOUND', 'Project not found.');
      return updated;
    }
  );

  // 4.12 Version-locked Exports (md, json, html, docx)
  app.get(
    '/v1/projects/:id/export',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        querystring: z.object({ format: z.enum(['md', 'json', 'html', 'docx']).default('md') }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      const { id } = req.params as { id: string };
      const { format } = req.query as { format: 'md' | 'json' | 'html' | 'docx' };

      const ws = await withOrgTx(db, user.orgId, (tx) => loadProjectWorkspaceData(tx, id));
      if (!ws) throw createError(404, 'NOT_FOUND', 'Project not found.');

      const exportInput = {
        project: ws.project,
        claims: ws.claims,
        conflicts: ws.conflicts,
        questions: ws.questions,
        proposals: ws.proposals,
      };

      if (format === 'json') {
        return reply
          .header('Content-Type', 'application/json')
          .send(exportProjectAsJson(exportInput));
      }
      if (format === 'html') {
        return reply
          .header('Content-Type', 'text/html; charset=utf-8')
          .send(exportProjectAsPrintHtml(exportInput));
      }
      if (format === 'docx') {
        const buf = await exportProjectAsDocx(exportInput);
        return reply
          .header(
            'Content-Type',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          )
          .header('Content-Disposition', `attachment; filename="brief-v${ws.project.version}.docx"`)
          .send(buf);
      }
      return reply
        .header('Content-Type', 'text/markdown; charset=utf-8')
        .send(exportProjectAsMarkdown(exportInput));
    }
  );

  // 4.14 Controlled Correction Capture (consent + anonymization + human review queue)
  app.post(
    '/v1/projects/:id/corrections',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: z.object({
          originalProposal: z.string().trim().min(1).max(2000),
          userCorrection: z.string().trim().min(1).max(2000),
          context: z.string().trim().min(1).max(5000),
          consentGiven: z.boolean(),
        }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      const { id } = req.params as { id: string };
      const body = req.body as {
        originalProposal: string;
        userCorrection: string;
        context: string;
        consentGiven: boolean;
      };

      if (!body.consentGiven) {
        throw createError(400, 'CONSENT_REQUIRED', 'Explicit consent is required to capture corrections.');
      }

      const { redactedText: anonymizedContext } = redactSensitiveText(body.context);
      const saved = await withOrgTx(db, user.orgId, async (tx) => {
        const [row] = await tx
          .insert(correctionCaptures)
          .values({
            orgId: user.orgId,
            projectId: id,
            originalProposal: body.originalProposal,
            userCorrection: body.userCorrection,
            anonymizedContext,
            consentGiven: true,
            reviewStatus: 'PENDING_REVIEW',
          })
          .returning();
        return row;
      });
      return reply.status(201).send(saved);
    }
  );
}
