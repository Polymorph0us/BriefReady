import { z } from 'zod';
import { PrioritySchema, ProvenanceSchema, RequirementCategorySchema } from './schema';

// --- A. Unified Claim View Model ---
export const ClaimViewStateSchema = z.enum([
  'Confirmed',
  'Proposed',
  'Conflicting',
  'Unresolved',
  'Rejected',
  'Missing',
  'Excluded',
]);
export type ClaimViewState = z.infer<typeof ClaimViewStateSchema>;

export const ClaimEvidenceViewSchema = z.object({
  id: z.string(),
  sourceId: z.string(),
  segmentId: z.string().nullable().optional(),
  quote: z.string(),
  quoteStart: z.number().int().nonnegative(),
  quoteEnd: z.number().int().positive(),
});

export const ClaimViewSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  slotId: z.string(),
  title: z.string(),
  category: RequirementCategorySchema,
  state: ClaimViewStateSchema,
  provenance: ProvenanceSchema,
  supportingEvidence: z.array(ClaimEvidenceViewSchema),
  verificationResult: z.object({
    supportChecksPassed: z.boolean(),
    entailmentVerified: z.boolean().optional(),
    reasons: z.array(z.string()),
  }),
  conflictIds: z.array(z.string()),
  questionIds: z.array(z.string()),
  userDecision: z
    .object({
      action: z.string(),
      decidedBy: z.string().optional(),
      decidedAt: z.string().optional(),
    })
    .nullable()
    .optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int().nonnegative(),
});
export type ClaimView = z.infer<typeof ClaimViewSchema>;

// --- 4.1 Thread Input & Parsing ---
export const SpeakerRoleSchema = z.enum(['client', 'team', 'unknown']);
export type SpeakerRole = z.infer<typeof SpeakerRoleSchema>;

export const ThreadMessageSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  sourceId: z.string(),
  messageOrder: z.number().int().nonnegative(),
  speakerName: z.string(),
  speakerRole: SpeakerRoleSchema,
  inferredRole: SpeakerRoleSchema,
  sentAtRaw: z.string().nullable().optional(),
  content: z.string().min(1),
  createdAt: z.string(),
});
export type ThreadMessage = z.infer<typeof ThreadMessageSchema>;

// --- 4.2 Conflict Detection & Resolution ---
export const ConflictStatusSchema = z.enum([
  'OPEN',
  'RESOLVED',
  'DISMISSED',
  'NEEDS_CLARIFICATION',
]);
export type ConflictStatus = z.infer<typeof ConflictStatusSchema>;

export const ConflictRecordSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  slotId: z.string(),
  comparisonType: z.enum(['typed', 'semantic']),
  status: ConflictStatusSchema,
  reason: z.string(),
  claimAId: z.string().nullable().optional(),
  claimBId: z.string().nullable().optional(),
  evidenceAQuote: z.string().nullable().optional(),
  evidenceBQuote: z.string().nullable().optional(),
  resolutionNote: z.string().nullable().optional(),
  resolvedBy: z.string().nullable().optional(),
  resolvedAt: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type ConflictRecord = z.infer<typeof ConflictRecordSchema>;

// --- C. Question & Answer Schema ---
export const QuestionTypeSchema = z.enum([
  'missing_info',
  'conflict',
  'ambiguous_term',
  'unclear_requirement',
  'acceptance_criteria',
]);
export type QuestionType = z.infer<typeof QuestionTypeSchema>;

export const QuestionStatusSchema = z.enum(['OPEN', 'SENT', 'ANSWERED', 'DISMISSED']);
export type QuestionStatus = z.infer<typeof QuestionStatusSchema>;

export const SuggestedOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
  measurableCriteria: z.string().optional(),
});
export type SuggestedOption = z.infer<typeof SuggestedOptionSchema>;

export const ProjectQuestionSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  relatedClaimIds: z.array(z.string()),
  relatedConflictIds: z.array(z.string()),
  questionText: z.string().min(1),
  questionType: QuestionTypeSchema,
  priority: PrioritySchema,
  blockingImpact: z.number().int().min(1).max(10),
  suggestedOptions: z.array(SuggestedOptionSchema),
  requiredClarification: z.string(),
  status: QuestionStatusSchema,
  orderingReason: z.string(),
  rankOrder: z.number().int().nonnegative(),
  answerId: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type ProjectQuestion = z.infer<typeof ProjectQuestionSchema>;

export const QuestionAnswerSchema = z.object({
  id: z.string(),
  questionId: z.string(),
  projectId: z.string(),
  selectedOptionId: z.string().nullable().optional(),
  answerText: z.string().min(1),
  provenance: ProvenanceSchema,
  createdBy: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type QuestionAnswer = z.infer<typeof QuestionAnswerSchema>;

// --- B. Reply-Change Format ---
export const ProposalStatusSchema = z.enum([
  'PENDING_REVIEW',
  'ACCEPTED',
  'REJECTED',
  'NEEDS_CLARIFICATION',
]);
export type ProposalStatus = z.infer<typeof ProposalStatusSchema>;

export const ReplyChangeProposalSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  replySourceId: z.string(),
  questionId: z.string().nullable().optional(),
  targetClaimId: z.string().nullable().optional(),
  slotId: z.string(),
  previousValue: z.string().nullable().optional(),
  proposedValue: z.string(),
  changeType: z.enum(['confirm', 'clarify', 'modify', 'exclude', 'add']),
  supportingQuote: z.string(),
  quoteStart: z.number().int().nonnegative().nullable().optional(),
  quoteEnd: z.number().int().positive().nullable().optional(),
  explanation: z.string(),
  validationResult: z.object({
    supported: z.boolean(),
    reasons: z.array(z.string()),
  }),
  status: ProposalStatusSchema,
  decidedBy: z.string().nullable().optional(),
  decidedAt: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type ReplyChangeProposal = z.infer<typeof ReplyChangeProposalSchema>;

// --- 4.8 Team Playbooks ---
export const PlaybookRuleSchema = z.object({
  id: z.string(),
  term: z.string(),
  question: z.string(),
  options: z.array(SuggestedOptionSchema),
});

export const PlaybookVersionDtoSchema = z.object({
  id: z.string(),
  playbookId: z.string(),
  version: z.number().int().positive(),
  rules: z.array(PlaybookRuleSchema),
  publishedAt: z.string(),
});
export type PlaybookVersionDto = z.infer<typeof PlaybookVersionDtoSchema>;

// --- 4.14 Correction Capture ---
export const CorrectionCaptureSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  originalProposal: z.string(),
  userCorrection: z.string(),
  anonymizedContext: z.string(),
  consentGiven: z.boolean(),
  reviewStatus: z.enum(['PENDING_REVIEW', 'APPROVED_FOR_DEV', 'REJECTED']),
  createdAt: z.string(),
});
export type CorrectionCapture = z.infer<typeof CorrectionCaptureSchema>;
