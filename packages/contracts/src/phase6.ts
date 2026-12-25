import { z } from 'zod';

// ── Upload lifecycle states ───────────────────────────────────────────────────
export const DocumentStatusSchema = z.enum([
  'UPLOADED',
  'VALIDATING',
  'QUEUED',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
  'DELETED',
]);
export type DocumentStatus = z.infer<typeof DocumentStatusSchema>;

export const DocumentFileTypeSchema = z.enum(['pdf', 'docx']);
export type DocumentFileType = z.infer<typeof DocumentFileTypeSchema>;

export const DocumentEvidenceSectionTypeSchema = z.enum([
  'page_block',
  'paragraph',
  'heading',
  'table',
]);
export type DocumentEvidenceSectionType = z.infer<typeof DocumentEvidenceSectionTypeSchema>;

export const EvidenceReviewStatusSchema = z.enum(['UNREVIEWED', 'VERIFIED', 'REJECTED']);
export type EvidenceReviewStatus = z.infer<typeof EvidenceReviewStatusSchema>;

// ── Document identity & metadata ──────────────────────────────────────────────
export const DocumentRecordSchema = z.object({
  id: z.string().uuid(),
  orgId: z.string().uuid(),
  projectId: z.string().uuid(),
  originalFilename: z.string(),
  fileType: DocumentFileTypeSchema,
  fileSizeBytes: z.number().int().nonnegative(),
  mimeType: z.string(),
  sha256Hash: z.string().length(64),
  storageKey: z.string(),
  status: DocumentStatusSchema,
  parserVersion: z.string(),
  pageCount: z.number().int().nonnegative().nullable(),
  paragraphCount: z.number().int().nonnegative().nullable(),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()).default({}),
  version: z.number().int().positive(),
  deletedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type DocumentRecord = z.infer<typeof DocumentRecordSchema>;

export const DocumentProcessingRunSchema = z.object({
  id: z.string().uuid(),
  documentId: z.string().uuid(),
  parserVersion: z.string(),
  status: DocumentStatusSchema,
  pageCount: z.number().int().nonnegative().nullable(),
  paragraphCount: z.number().int().nonnegative().nullable(),
  evidenceCount: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative(),
  errorMessage: z.string().nullable(),
  createdAt: z.string().datetime(),
});
export type DocumentProcessingRun = z.infer<typeof DocumentProcessingRunSchema>;

// ── Canonical page/paragraph-level evidence ───────────────────────────────────
export const DocumentEvidenceSchema = z.object({
  id: z.string().uuid(),
  orgId: z.string().uuid(),
  projectId: z.string().uuid(),
  documentId: z.string().uuid(),
  documentVersion: z.number().int().positive(),
  sourceFileHash: z.string().length(64),
  fileType: DocumentFileTypeSchema,
  /** 1-based page number for PDF; null for DOCX (never invented) */
  pageNumber: z.number().int().positive().nullable(),
  /** 0-based page index for PDF; null for DOCX */
  pageIndex: z.number().int().nonnegative().nullable(),
  /** Stable paragraph/block identifier (e.g., docx-p-0001, pdf-p1-b1) */
  paragraphId: z.string().nullable(),
  /** Heading hierarchy path for DOCX where available */
  headingPath: z.string().nullable(),
  sectionType: DocumentEvidenceSectionTypeSchema,
  charStart: z.number().int().nonnegative().nullable(),
  charEnd: z.number().int().nonnegative().nullable(),
  excerpt: z.string(),
  extractionMethod: z.string(),
  parserVersion: z.string(),
  confidence: z.number().min(0).max(1),
  reviewStatus: EvidenceReviewStatusSchema,
  linkedClaimIds: z.array(z.string().uuid()).default([]),
  createdAt: z.string().datetime(),
});
export type DocumentEvidence = z.infer<typeof DocumentEvidenceSchema>;

// ── Upload & evidence request DTOs ────────────────────────────────────────────
export const UploadDocumentRequestSchema = z.object({
  filename: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(128),
  contentBase64: z.string().min(1),
});
export type UploadDocumentRequest = z.infer<typeof UploadDocumentRequestSchema>;

export const UpdateEvidenceReviewSchema = z.object({
  reviewStatus: EvidenceReviewStatusSchema,
});
export type UpdateEvidenceReview = z.infer<typeof UpdateEvidenceReviewSchema>;

export const LinkDocumentEvidenceSchema = z.object({
  evidenceId: z.string().uuid(),
});
export type LinkDocumentEvidence = z.infer<typeof LinkDocumentEvidenceSchema>;

// ── Analytics & Insights schemas ──────────────────────────────────────────────
export const AnalyticsQuerySchema = z.object({
  projectId: z.string().uuid().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
});
export type AnalyticsQuery = z.infer<typeof AnalyticsQuerySchema>;

export const MissedSlotMetricSchema = z.object({
  slotKey: z.string(),
  incompleteCount: z.number().int().nonnegative(),
  notSureCount: z.number().int().nonnegative(),
  clarificationRequestedCount: z.number().int().nonnegative(),
  totalOccurrences: z.number().int().nonnegative(),
  affectedProjects: z.number().int().nonnegative(),
  percentageOfProjects: z.number().min(0).max(100),
});
export type MissedSlotMetric = z.infer<typeof MissedSlotMetricSchema>;

export const TimeToApprovalMetricSchema = z.object({
  averageHours: z.number().nonnegative().nullable(),
  medianHours: z.number().nonnegative().nullable(),
  approvedCount: z.number().int().nonnegative(),
  pendingCount: z.number().int().nonnegative(),
  excludedIncompleteCount: z.number().int().nonnegative(),
});
export type TimeToApprovalMetric = z.infer<typeof TimeToApprovalMetricSchema>;

export const ChangesPerProjectMetricSchema = z.object({
  totalProjects: z.number().int().nonnegative(),
  totalIncomingRequests: z.number().int().nonnegative(),
  totalAcceptedChangeRequests: z.number().int().nonnegative(),
  totalRejectedRequests: z.number().int().nonnegative(),
  avgIncomingRequestsPerProject: z.number().nonnegative(),
  avgAcceptedChangesPerProject: z.number().nonnegative(),
  byClassification: z.object({
    IN_SCOPE: z.number().int().nonnegative(),
    SCOPE_CHANGE: z.number().int().nonnegative(),
    NEW_REQUEST: z.number().int().nonnegative(),
    UNCLEAR: z.number().int().nonnegative(),
  }),
});
export type ChangesPerProjectMetric = z.infer<typeof ChangesPerProjectMetricSchema>;

export const AnalyticsDashboardResponseSchema = z.object({
  window: z.object({
    from: z.string().nullable(),
    to: z.string().nullable(),
    projectId: z.string().uuid().nullable(),
  }),
  missedSlots: z.array(MissedSlotMetricSchema),
  timeToApproval: TimeToApprovalMetricSchema,
  changesPerProject: ChangesPerProjectMetricSchema,
  definitions: z.object({
    missedSlots: z.string(),
    timeToApproval: z.string(),
    changesPerProject: z.string(),
  }),
});
export type AnalyticsDashboardResponse = z.infer<typeof AnalyticsDashboardResponseSchema>;

// ── Optional feature flags (all DISABLED by default) ──────────────────────────
export const Phase6FeatureFlagsSchema = z.object({
  ocrEnabled: z.boolean().default(false),
  voiceEnabled: z.boolean().default(false),
  multilingualEnabled: z.boolean().default(false),
  webhooksEnabled: z.boolean().default(false),
  cacheEnabled: z.boolean().default(false),
});
export type Phase6FeatureFlags = z.infer<typeof Phase6FeatureFlagsSchema>;
