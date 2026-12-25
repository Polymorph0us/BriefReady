import { and, asc, desc, eq, isNull, ne } from 'drizzle-orm';
import { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  AnalyticsQuerySchema,
  LinkDocumentEvidenceSchema,
  UpdateEvidenceReviewSchema,
  UploadDocumentRequestSchema,
} from '@briefready/contracts';
import {
  computeAnalyticsDashboard,
  getPhase6FeatureFlags,
  LocalObjectStorage,
  ObjectStorageProvider,
  parseDocumentIsolated,
  PHASE6_PARSER_VERSION,
  validateDocumentUpload,
} from '@briefready/core/phase6';
import { appendAuditEntry } from './auditAndOutbox';
import { DbClient, withOrgTx } from './db/client';
import {
  approvals,
  baselineVersions,
  changeInboxItems,
  changeRequests,
  claimDocumentEvidence,
  claims,
  clientPortalSubmissions,
  documentEvidence,
  documentProcessingRuns,
  documents,
  projectQuestions,
  projects,
  shareLinks,
} from './db/schema';

export interface Phase6Deps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  app: any;
  db: DbClient;
  storage?: ObjectStorageProvider;
  authenticate: (req: FastifyRequest, reply: FastifyReply, requireCsrf?: boolean) => Promise<void>;
  createError: (statusCode: number, code: string, message: string) => Error;
}

function formatDocumentRow(row: typeof documents.$inferSelect) {
  return {
    id: row.id,
    orgId: row.orgId,
    projectId: row.projectId,
    originalFilename: row.originalFilename,
    fileType: row.fileType as 'pdf' | 'docx',
    fileSizeBytes: row.fileSizeBytes,
    mimeType: row.mimeType,
    sha256Hash: row.sha256Hash,
    storageKey: row.storageKey,
    status: row.status,
    parserVersion: row.parserVersion,
    pageCount: row.pageCount,
    paragraphCount: row.paragraphCount,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    metadata: (row.metadata || {}) as Record<string, unknown>,
    version: row.version,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function persistParsedEvidence(
  tx: DbClient,
  orgId: string,
  projectId: string,
  documentId: string,
  documentVersion: number,
  sourceFileHash: string,
  fileType: 'pdf' | 'docx',
  parsed: Awaited<ReturnType<typeof parseDocumentIsolated>>
) {
  const rowsToInsert: Array<typeof documentEvidence.$inferInsert> = [];

  if (fileType === 'pdf' && parsed.pages) {
    for (const page of parsed.pages) {
      if (page.blocks.length > 0) {
        for (const block of page.blocks) {
          rowsToInsert.push({
            orgId,
            projectId,
            documentId,
            documentVersion,
            sourceFileHash,
            fileType: 'pdf',
            pageNumber: page.pageNumber,
            pageIndex: page.pageIndex,
            paragraphId: block.blockId,
            headingPath: null,
            sectionType: 'page_block',
            charStart: block.charStart,
            charEnd: block.charEnd,
            excerpt: block.text,
            extractionMethod: 'pdf-flate-text-v1',
            parserVersion: parsed.parserVersion,
            confidence: 1.0,
            reviewStatus: 'UNREVIEWED',
          });
        }
      } else if (page.text) {
        rowsToInsert.push({
          orgId,
          projectId,
          documentId,
          documentVersion,
          sourceFileHash,
          fileType: 'pdf',
          pageNumber: page.pageNumber,
          pageIndex: page.pageIndex,
          paragraphId: `pdf-p${page.pageNumber}-b1`,
          headingPath: null,
          sectionType: 'page_block',
          charStart: 0,
          charEnd: page.text.length,
          excerpt: page.text,
          extractionMethod: 'pdf-flate-text-v1',
          parserVersion: parsed.parserVersion,
          confidence: 1.0,
          reviewStatus: 'UNREVIEWED',
        });
      }
    }
  } else if (fileType === 'docx' && parsed.paragraphs) {
    for (const p of parsed.paragraphs) {
      rowsToInsert.push({
        orgId,
        projectId,
        documentId,
        documentVersion,
        sourceFileHash,
        fileType: 'docx',
        pageNumber: null, // Never invent page numbers for DOCX
        pageIndex: null,
        paragraphId: p.paragraphId,
        headingPath: p.headingPath,
        sectionType: p.sectionType,
        charStart: null,
        charEnd: null,
        excerpt: p.text,
        extractionMethod: 'docx-xml-v1',
        parserVersion: parsed.parserVersion,
        confidence: 1.0,
        reviewStatus: 'UNREVIEWED',
      });
    }
  }

  if (rowsToInsert.length > 0) {
    await tx.insert(documentEvidence).values(rowsToInsert);
  }
  return rowsToInsert.length;
}

export function registerPhase6Routes(deps: Phase6Deps) {
  const { app, db, authenticate, createError } = deps;
  const storage: ObjectStorageProvider = deps.storage ?? new LocalObjectStorage();

  // Feature flags (all optional Phase 6 features default to DISABLED)
  app.get('/v1/phase6/flags', async () => getPhase6FeatureFlags());

  // ── 6.1 Upload Document (PDF / DOCX) ────────────────────────────────────────
  app.post(
    '/v1/projects/:projectId/documents',
    {
      bodyLimit: 15 * 1024 * 1024, // Allows 10 MiB binary encoded as base64
      schema: {
        params: z.object({ projectId: z.string().uuid() }),
        body: UploadDocumentRequestSchema,
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply);
      const user = req.authUser!;
      const { projectId } = req.params as { projectId: string };
      const { filename, mimeType, contentBase64 } = req.body as z.infer<
        typeof UploadDocumentRequestSchema
      >;

      let content: Buffer;
      try {
        content = Buffer.from(contentBase64, 'base64');
      } catch {
        throw createError(400, 'INVALID_ENCODING', 'Invalid base64 file content.');
      }

      const validation = validateDocumentUpload({ filename, mimeType, content });
      if (!validation.valid || !validation.fileType || !validation.safeFilename || !validation.sha256Hash) {
        throw createError(
          400,
          validation.errorCode || 'INVALID_UPLOAD',
          validation.errorMessage || 'Document failed validation.'
        );
      }

      // Verify project exists in tenant before writing to object storage
      const projExists = await withOrgTx(db, user.orgId, async (tx) => {
        const rows = await tx
          .select({ id: projects.id })
          .from(projects)
          .where(and(eq(projects.id, projectId), isNull(projects.deletedAt)))
          .limit(1);
        return rows.length > 0;
      });
      if (!projExists) {
        throw createError(404, 'PROJECT_NOT_FOUND', 'Project not found.');
      }

      const storageKey = storage.buildTenantKey(user.orgId, projectId, validation.fileType);
      await storage.putObject(storageKey, content);

      // Run isolated document parser outside main event loop with stripped env & limits
      const parsed = await parseDocumentIsolated(validation.fileType, content);

      const result = await withOrgTx(db, user.orgId, async (tx) => {
        const status = parsed.ok ? 'COMPLETED' : 'FAILED';
        const pageCount = parsed.pages ? parsed.pages.length : null;
        const paragraphCount = parsed.paragraphs ? parsed.paragraphs.length : null;

        const [doc] = await tx
          .insert(documents)
          .values({
            orgId: user.orgId,
            projectId,
            originalFilename: validation.safeFilename!,
            fileType: validation.fileType!,
            fileSizeBytes: content.length,
            mimeType: mimeType.split(';')[0].trim().toLowerCase(),
            sha256Hash: validation.sha256Hash!,
            storageKey,
            status,
            parserVersion: parsed.parserVersion || PHASE6_PARSER_VERSION,
            pageCount,
            paragraphCount,
            errorCode: parsed.ok ? null : parsed.errorCode || 'PARSER_ERROR',
            errorMessage: parsed.ok ? null : parsed.errorMessage || 'Failed to parse document.',
            metadata: parsed.metadata || {},
            version: 1,
          })
          .returning();

        let evidenceCount = 0;
        if (parsed.ok) {
          evidenceCount = await persistParsedEvidence(
            tx,
            user.orgId,
            projectId,
            doc.id,
            doc.version,
            doc.sha256Hash,
            validation.fileType!,
            parsed
          );
        }

        const [run] = await tx
          .insert(documentProcessingRuns)
          .values({
            orgId: user.orgId,
            documentId: doc.id,
            parserVersion: parsed.parserVersion || PHASE6_PARSER_VERSION,
            status,
            pageCount,
            paragraphCount,
            evidenceCount,
            durationMs: parsed.durationMs,
            errorMessage: parsed.ok ? null : parsed.errorMessage || null,
          })
          .returning();

        await appendAuditEntry(tx, {
          orgId: user.orgId,
          projectId,
          action: parsed.ok ? 'DOCUMENT_INGESTED' : 'DOCUMENT_INGESTION_FAILED',
          actor: user.email,
          entityType: 'document',
          entityId: doc.id,
          metadata: {
            fileType: doc.fileType,
            sha256Hash: doc.sha256Hash,
            fileSizeBytes: doc.fileSizeBytes,
            evidenceCount,
            errorCode: doc.errorCode,
          },
        });

        return { document: formatDocumentRow(doc), run, evidenceCount };
      });

      return reply.status(parsed.ok ? 201 : 422).send(result);
    }
  );

  // List documents for a project
  app.get(
    '/v1/projects/:projectId/documents',
    { schema: { params: z.object({ projectId: z.string().uuid() }) } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      const { projectId } = req.params as { projectId: string };

      const rows = await withOrgTx(db, user.orgId, async (tx) =>
        tx
          .select()
          .from(documents)
          .where(and(eq(documents.projectId, projectId), ne(documents.status, 'DELETED')))
          .orderBy(desc(documents.createdAt))
      );

      return { documents: rows.map(formatDocumentRow) };
    }
  );

  // Get single document + processing run history
  app.get(
    '/v1/documents/:documentId',
    { schema: { params: z.object({ documentId: z.string().uuid() }) } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      const { documentId } = req.params as { documentId: string };

      const data = await withOrgTx(db, user.orgId, async (tx) => {
        const [doc] = await tx
          .select()
          .from(documents)
          .where(eq(documents.id, documentId))
          .limit(1);
        if (!doc) return null;
        const runs = await tx
          .select()
          .from(documentProcessingRuns)
          .where(eq(documentProcessingRuns.documentId, documentId))
          .orderBy(desc(documentProcessingRuns.createdAt));
        return { document: formatDocumentRow(doc), runs };
      });

      if (!data) throw createError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
      return data;
    }
  );

  // Secure authenticated document download (never exposes public storage URLs)
  app.get(
    '/v1/documents/:documentId/download',
    { schema: { params: z.object({ documentId: z.string().uuid() }) } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      const { documentId } = req.params as { documentId: string };

      const doc = await withOrgTx(db, user.orgId, async (tx) => {
        const rows = await tx
          .select()
          .from(documents)
          .where(and(eq(documents.id, documentId), ne(documents.status, 'DELETED')))
          .limit(1);
        return rows[0] ?? null;
      });
      if (!doc) throw createError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');

      const content = await storage.getObject(doc.storageKey);
      reply.header('Content-Type', doc.mimeType);
      reply.header('Content-Disposition', `attachment; filename="${doc.originalFilename.replace(/"/g, '')}"`);
      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header('Cache-Control', 'private, no-store');
      return reply.send(content);
    }
  );

  // Reprocess document (preserves original file & prior processing runs)
  app.post(
    '/v1/documents/:documentId/reprocess',
    { schema: { params: z.object({ documentId: z.string().uuid() }) } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply);
      const user = req.authUser!;
      const { documentId } = req.params as { documentId: string };

      const doc = await withOrgTx(db, user.orgId, async (tx) => {
        const rows = await tx
          .select()
          .from(documents)
          .where(and(eq(documents.id, documentId), ne(documents.status, 'DELETED')))
          .limit(1);
        return rows[0] ?? null;
      });
      if (!doc) throw createError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');

      const content = await storage.getObject(doc.storageKey);
      const parsed = await parseDocumentIsolated(doc.fileType as 'pdf' | 'docx', content);

      const updated = await withOrgTx(db, user.orgId, async (tx) => {
        const nextVersion = doc.version + 1;
        const status = parsed.ok ? 'COMPLETED' : 'FAILED';
        const pageCount = parsed.pages ? parsed.pages.length : null;
        const paragraphCount = parsed.paragraphs ? parsed.paragraphs.length : null;

        let evidenceCount = 0;
        if (parsed.ok) {
          evidenceCount = await persistParsedEvidence(
            tx,
            user.orgId,
            doc.projectId,
            doc.id,
            nextVersion,
            doc.sha256Hash,
            doc.fileType as 'pdf' | 'docx',
            parsed
          );
        }

        const [saved] = await tx
          .update(documents)
          .set({
            status,
            version: nextVersion,
            parserVersion: parsed.parserVersion || PHASE6_PARSER_VERSION,
            pageCount,
            paragraphCount,
            errorCode: parsed.ok ? null : parsed.errorCode || 'PARSER_ERROR',
            errorMessage: parsed.ok ? null : parsed.errorMessage || null,
            updatedAt: new Date(),
          })
          .where(eq(documents.id, doc.id))
          .returning();

        const [run] = await tx
          .insert(documentProcessingRuns)
          .values({
            orgId: user.orgId,
            documentId: doc.id,
            parserVersion: parsed.parserVersion || PHASE6_PARSER_VERSION,
            status,
            pageCount,
            paragraphCount,
            evidenceCount,
            durationMs: parsed.durationMs,
            errorMessage: parsed.ok ? null : parsed.errorMessage || null,
          })
          .returning();

        await appendAuditEntry(tx, {
          orgId: user.orgId,
          projectId: doc.projectId,
          action: 'DOCUMENT_REPROCESSED',
          actor: user.email,
          entityType: 'document',
          entityId: doc.id,
          metadata: { nextVersion, status, evidenceCount },
        });

        return { document: formatDocumentRow(saved), run, evidenceCount };
      });

      return updated;
    }
  );

  // Delete document & clean up object storage
  app.delete(
    '/v1/documents/:documentId',
    { schema: { params: z.object({ documentId: z.string().uuid() }) } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply);
      const user = req.authUser!;
      const { documentId } = req.params as { documentId: string };

      const deleted = await withOrgTx(db, user.orgId, async (tx) => {
        const [doc] = await tx
          .select()
          .from(documents)
          .where(eq(documents.id, documentId))
          .limit(1);
        if (!doc) return null;

        await tx
          .update(documents)
          .set({ status: 'DELETED', deletedAt: new Date(), updatedAt: new Date() })
          .where(eq(documents.id, doc.id));

        await appendAuditEntry(tx, {
          orgId: user.orgId,
          projectId: doc.projectId,
          action: 'DOCUMENT_DELETED',
          actor: user.email,
          entityType: 'document',
          entityId: doc.id,
          metadata: { sha256Hash: doc.sha256Hash },
        });

        return doc;
      });

      if (!deleted) throw createError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
      await storage.deleteObject(deleted.storageKey);
      return { deleted: true, documentId: deleted.id };
    }
  );

  // ── 6.2 Document Evidence Endpoints ─────────────────────────────────────────
  app.get(
    '/v1/documents/:documentId/evidence',
    {
      schema: {
        params: z.object({ documentId: z.string().uuid() }),
        querystring: z.object({
          pageNumber: z.coerce.number().int().positive().optional(),
          documentVersion: z.coerce.number().int().positive().optional(),
        }),
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      const { documentId } = req.params as { documentId: string };
      const { pageNumber, documentVersion } = req.query as {
        pageNumber?: number;
        documentVersion?: number;
      };

      const rows = await withOrgTx(db, user.orgId, async (tx) => {
        const conditions = [eq(documentEvidence.documentId, documentId)];
        if (pageNumber !== undefined) conditions.push(eq(documentEvidence.pageNumber, pageNumber));
        if (documentVersion !== undefined) {
          conditions.push(eq(documentEvidence.documentVersion, documentVersion));
        }

        const evRows = await tx
          .select()
          .from(documentEvidence)
          .where(and(...conditions))
          .orderBy(asc(documentEvidence.pageNumber), asc(documentEvidence.paragraphId), asc(documentEvidence.createdAt));

        const links = await tx
          .select()
          .from(claimDocumentEvidence)
          .innerJoin(
            documentEvidence,
            eq(claimDocumentEvidence.documentEvidenceId, documentEvidence.id)
          )
          .where(eq(documentEvidence.documentId, documentId));

        const linkedByEv = new Map<string, string[]>();
        for (const l of links) {
          const evId = l.claim_document_evidence.documentEvidenceId;
          const arr = linkedByEv.get(evId) ?? [];
          arr.push(l.claim_document_evidence.claimId);
          linkedByEv.set(evId, arr);
        }

        return evRows.map((ev) => ({
          id: ev.id,
          orgId: ev.orgId,
          projectId: ev.projectId,
          documentId: ev.documentId,
          documentVersion: ev.documentVersion,
          sourceFileHash: ev.sourceFileHash,
          fileType: ev.fileType,
          pageNumber: ev.pageNumber,
          pageIndex: ev.pageIndex,
          paragraphId: ev.paragraphId,
          headingPath: ev.headingPath,
          sectionType: ev.sectionType,
          charStart: ev.charStart,
          charEnd: ev.charEnd,
          excerpt: ev.excerpt,
          extractionMethod: ev.extractionMethod,
          parserVersion: ev.parserVersion,
          confidence: ev.confidence,
          reviewStatus: ev.reviewStatus,
          linkedClaimIds: linkedByEv.get(ev.id) ?? [],
          createdAt: ev.createdAt.toISOString(),
        }));
      });

      return { evidence: rows };
    }
  );

  app.patch(
    '/v1/document-evidence/:evidenceId',
    {
      schema: {
        params: z.object({ evidenceId: z.string().uuid() }),
        body: UpdateEvidenceReviewSchema,
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply);
      const user = req.authUser!;
      const { evidenceId } = req.params as { evidenceId: string };
      const { reviewStatus } = req.body as z.infer<typeof UpdateEvidenceReviewSchema>;

      const updated = await withOrgTx(db, user.orgId, async (tx) => {
        const [ev] = await tx
          .update(documentEvidence)
          .set({ reviewStatus })
          .where(eq(documentEvidence.id, evidenceId))
          .returning();
        return ev ?? null;
      });

      if (!updated) throw createError(404, 'EVIDENCE_NOT_FOUND', 'Document evidence not found.');
      return { evidence: updated };
    }
  );

  app.post(
    '/v1/claims/:claimId/document-evidence',
    {
      schema: {
        params: z.object({ claimId: z.string().uuid() }),
        body: LinkDocumentEvidenceSchema,
      },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply);
      const user = req.authUser!;
      const { claimId } = req.params as { claimId: string };
      const { evidenceId } = req.body as z.infer<typeof LinkDocumentEvidenceSchema>;

      const linked = await withOrgTx(db, user.orgId, async (tx) => {
        const [claim] = await tx.select().from(claims).where(eq(claims.id, claimId)).limit(1);
        const [ev] = await tx
          .select()
          .from(documentEvidence)
          .where(eq(documentEvidence.id, evidenceId))
          .limit(1);
        if (!claim || !ev) return null;
        if (claim.projectId !== ev.projectId) {
          throw createError(400, 'PROJECT_MISMATCH', 'Claim and document evidence must belong to the same project.');
        }

        await tx
          .insert(claimDocumentEvidence)
          .values({
            orgId: user.orgId,
            claimId,
            documentEvidenceId: evidenceId,
          })
          .onConflictDoNothing();

        return { claimId, evidenceId };
      });

      if (!linked) throw createError(404, 'NOT_FOUND', 'Claim or document evidence not found.');
      return reply.status(201).send(linked);
    }
  );

  app.get(
    '/v1/claims/:claimId/document-evidence',
    { schema: { params: z.object({ claimId: z.string().uuid() }) } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      const { claimId } = req.params as { claimId: string };

      const rows = await withOrgTx(db, user.orgId, async (tx) =>
        tx
          .select({
            id: documentEvidence.id,
            documentId: documentEvidence.documentId,
            documentVersion: documentEvidence.documentVersion,
            sourceFileHash: documentEvidence.sourceFileHash,
            fileType: documentEvidence.fileType,
            pageNumber: documentEvidence.pageNumber,
            pageIndex: documentEvidence.pageIndex,
            paragraphId: documentEvidence.paragraphId,
            headingPath: documentEvidence.headingPath,
            sectionType: documentEvidence.sectionType,
            excerpt: documentEvidence.excerpt,
            reviewStatus: documentEvidence.reviewStatus,
            originalFilename: documents.originalFilename,
          })
          .from(claimDocumentEvidence)
          .innerJoin(
            documentEvidence,
            eq(claimDocumentEvidence.documentEvidenceId, documentEvidence.id)
          )
          .innerJoin(documents, eq(documentEvidence.documentId, documents.id))
          .where(eq(claimDocumentEvidence.claimId, claimId))
      );

      return { evidence: rows };
    }
  );

  // ── 6.3 Analytics Dashboard ─────────────────────────────────────────────────
  app.get(
    '/v1/analytics/dashboard',
    { schema: { querystring: AnalyticsQuerySchema } },
    async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      const { projectId, from, to } = req.query as z.infer<typeof AnalyticsQuerySchema>;

      const dashboard = await withOrgTx(db, user.orgId, async (tx) => {
        const projRows = await tx
          .select({ id: projects.id })
          .from(projects)
          .where(isNull(projects.deletedAt));

        const qRows = await tx.select().from(projectQuestions);
        const subRows = await tx.select().from(clientPortalSubmissions);
        const shareRows = await tx
          .select({
            id: shareLinks.id,
            projectId: shareLinks.projectId,
            baselineVersionId: shareLinks.baselineVersionId,
            versionHash: baselineVersions.canonicalHash,
            createdAt: shareLinks.createdAt,
          })
          .from(shareLinks)
          .innerJoin(baselineVersions, eq(shareLinks.baselineVersionId, baselineVersions.id));

        const approvalRows = await tx.select().from(approvals);
        const inboxRows = await tx.select().from(changeInboxItems);
        const changeReqRows = await tx.select().from(changeRequests);

        return computeAnalyticsDashboard({
          window: {
            from: from || null,
            to: to || null,
            projectId: projectId || null,
          },
          projectIds: projRows.map((p) => p.id),
          questions: qRows.map((q) => ({
            id: q.id,
            projectId: q.projectId,
            questionType: q.questionType,
            status: q.status,
            createdAt: q.createdAt.toISOString(),
          })),
          portalSubmissions: subRows.map((s) => ({
            id: s.id,
            projectId: s.projectId,
            questionId: s.questionId,
            choice: s.choice,
            createdAt: s.createdAt.toISOString(),
          })),
          shareLinks: shareRows.map((sl) => ({
            id: sl.id,
            projectId: sl.projectId,
            baselineVersionId: sl.baselineVersionId,
            versionHash: sl.versionHash,
            createdAt: sl.createdAt.toISOString(),
          })),
          approvals: approvalRows.map((a) => ({
            id: a.id,
            projectId: a.projectId,
            baselineVersionId: a.baselineVersionId,
            versionHash: a.versionHash,
            approvedAt: a.approvedAt.toISOString(),
          })),
          changeInboxItems: inboxRows.map((i) => ({
            id: i.id,
            projectId: i.projectId,
            suggestedClassification: i.suggestedClassification,
            finalClassification: i.finalClassification,
            reviewStatus: i.reviewStatus,
            createdAt: i.createdAt.toISOString(),
          })),
          changeRequests: changeReqRows.map((c) => ({
            id: c.id,
            projectId: c.projectId,
            inboxItemId: c.inboxItemId,
            status: c.status,
            createdAt: c.createdAt.toISOString(),
          })),
        });
      });

      return dashboard;
    }
  );
}
