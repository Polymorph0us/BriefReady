import { z } from 'zod';
import { ClaimViewSchema } from './phase4';

// --- 2.2 / 5.3 Permission Model ---
export const EffectiveRoleSchema = z.enum(['owner', 'editor', 'viewer', 'external_client']);
export type EffectiveRole = z.infer<typeof EffectiveRoleSchema>;

export const PermissionActionSchema = z.enum([
  'project:read',
  'project:write',
  'project:delete',
  'project:export',
  'baseline:create',
  'comment:read',
  'comment:write',
  'comment:delete',
  'share:create',
  'share:revoke',
  'approval:submit',
  'approval:read',
  'audit:read',
  'change:classify',
  'change:review',
  'portal:access',
  'portal:answer',
]);
export type PermissionAction = z.infer<typeof PermissionActionSchema>;

// --- 2.3 / 5.9 Change Categories ---
export const ChangeClassificationSchema = z.enum([
  'IN_SCOPE',
  'SCOPE_CHANGE',
  'NEW_REQUEST',
  'UNCLEAR',
]);
export type ChangeClassification = z.infer<typeof ChangeClassificationSchema>;

// --- 5.2 Baselines & Immutable Versions ---
export const BaselineVersionSchema = z.object({
  id: z.string(),
  baselineId: z.string(),
  projectId: z.string(),
  versionNumber: z.number().int().positive(),
  parentVersionId: z.string().nullable(),
  canonicalHash: z.string().min(64).max(64),
  claimsSnapshot: z.array(ClaimViewSchema),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});
export type BaselineVersion = z.infer<typeof BaselineVersionSchema>;

export const DiffChangeKindSchema = z.enum(['added', 'removed', 'modified', 'unchanged']);
export type DiffChangeKind = z.infer<typeof DiffChangeKindSchema>;

export const DiffEntrySchema = z.object({
  slotId: z.string(),
  kind: DiffChangeKindSchema,
  before: ClaimViewSchema.nullable(),
  after: ClaimViewSchema.nullable(),
  changedFields: z.array(z.string()),
});
export type DiffEntry = z.infer<typeof DiffEntrySchema>;

export const SemanticDiffSchema = z.object({
  fromVersionId: z.string(),
  fromVersionNumber: z.number().int().positive(),
  fromHash: z.string(),
  toVersionId: z.string(),
  toVersionNumber: z.number().int().positive(),
  toHash: z.string(),
  entries: z.array(DiffEntrySchema),
  summary: z.object({
    added: z.number().int().nonnegative(),
    removed: z.number().int().nonnegative(),
    modified: z.number().int().nonnegative(),
    unchanged: z.number().int().nonnegative(),
  }),
});
export type SemanticDiff = z.infer<typeof SemanticDiffSchema>;

// --- 5.3 Comments ---
export const CreateCommentRequestSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  baselineVersionId: z.string().uuid().optional(),
});

// --- 5.4 Share Links ---
export const CreateShareLinkRequestSchema = z.object({
  baselineVersionId: z.string().uuid(),
  clientEmail: z.string().email().optional(),
  expiresInHours: z.number().int().min(1).max(720).default(168),
});

// --- 5.6 Client Portal ---
export const PortalAnswerChoiceSchema = z.enum(['specific', 'not_sure', 'you_decide']);
export type PortalAnswerChoice = z.infer<typeof PortalAnswerChoiceSchema>;

export const PortalAnswerSubmissionSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string().uuid(),
        choice: PortalAnswerChoiceSchema,
        answerText: z.string().trim().max(2000).optional(),
        context: z.string().trim().max(1000).optional(),
      })
    )
    .min(1),
});

// --- 5.7 Version-Bound Approval ---
export const ApproveBaselineRequestSchema = z.object({
  versionId: z.string().uuid(),
  versionHash: z.string().min(64).max(64),
  approverEmail: z.string().email(),
  approverName: z.string().trim().min(1).max(120),
  verificationCode: z.string().trim().min(4).max(12),
});

// --- 5.8 Audit Chain ---
export const AuditEntrySchema = z.object({
  id: z.string(),
  orgId: z.string(),
  projectId: z.string().nullable(),
  seq: z.number().int().positive(),
  action: z.string(),
  actor: z.string(),
  entityType: z.string(),
  entityId: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()),
  prevHash: z.string(),
  entryHash: z.string(),
  createdAt: z.string(),
});
export type AuditEntry = z.infer<typeof AuditEntrySchema>;

// --- 5.11 "Was this included?" Scope Search ---
export const ScopeSearchStatusSchema = z.enum([
  'covered',
  'partially_covered',
  'not_covered',
  'insufficient_evidence',
]);
export type ScopeSearchStatus = z.infer<typeof ScopeSearchStatusSchema>;

export const ScopeSearchResultSchema = z.object({
  question: z.string(),
  status: ScopeSearchStatusSchema,
  explanation: z.string(),
  baselineVersionId: z.string().nullable(),
  baselineVersionNumber: z.number().int().positive().nullable(),
  baselineHash: z.string().nullable(),
  matchedClaims: z.array(
    z.object({
      claimId: z.string(),
      slotId: z.string(),
      title: z.string(),
      evidenceQuotes: z.array(z.string()),
    })
  ),
});
export type ScopeSearchResult = z.infer<typeof ScopeSearchResultSchema>;
