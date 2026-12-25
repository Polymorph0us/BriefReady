import { z } from 'zod';
import {
  PrioritySchema,
  RequirementCategorySchema,
  VagueTermFilterSchema,
} from './schema';
import { ClaimStateSchema } from './domain';

export const PIPELINE_VERSION_V1 = 'p3-v1';

export const JobStateSchema = z.enum([
  'QUEUED',
  'RUNNING',
  'COMPLETED',
  'FAILED',
  'RETRYING',
  'DEAD_LETTER',
  'CANCELLED',
]);
export type JobState = z.infer<typeof JobStateSchema>;

export const JOB_STATE_TRANSITIONS: Record<JobState, readonly JobState[]> = {
  QUEUED: ['RUNNING', 'CANCELLED'],
  RUNNING: ['COMPLETED', 'RETRYING', 'FAILED', 'CANCELLED'],
  RETRYING: ['RUNNING', 'DEAD_LETTER', 'CANCELLED'],
  FAILED: ['RETRYING', 'DEAD_LETTER'],
  COMPLETED: [],
  DEAD_LETTER: [],
  CANCELLED: [],
};

export function canTransitionJobState(from: JobState, to: JobState): boolean {
  return JOB_STATE_TRANSITIONS[from].includes(to);
}

export const PipelineStageSchema = z.enum([
  'segment',
  'extract',
  'verify',
  'map_slots',
  'detect_conflicts',
  'draft_questions',
]);
export type PipelineStage = z.infer<typeof PipelineStageSchema>;

export const JobTypeSchema = z.enum(['analyze_source', 'reverify_project']);
export type JobType = z.infer<typeof JobTypeSchema>;

export const AnalysisJobPayloadSchema = z.object({
  jobId: z.string().uuid(),
  orgId: z.string().uuid(),
  projectId: z.string().uuid(),
  sourceId: z.string().uuid(),
  pipelineVersion: z.string().min(1).default(PIPELINE_VERSION_V1),
  jobType: JobTypeSchema.default('analyze_source'),
  inputRefs: z.object({
    catalogueVersionId: z.string().min(1),
    templateHint: z.string().optional(),
    vagueTermFilter: VagueTermFilterSchema.default('auto'),
  }),
  createdAt: z.string(),
  metadata: z.record(z.string(), z.string()).default({}),
  idempotencyKey: z.string().min(1),
});
export type AnalysisJobPayload = z.infer<typeof AnalysisJobPayloadSchema>;

// --- Stage Contracts ---

export const StageSegmentSchema = z.object({
  id: z.string().min(1),
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
  text: z.string().min(1),
});

export const SegmentInputSchema = z.object({
  sourceId: z.string().min(1),
  text: z.string().min(1),
});
export const SegmentOutputSchema = z.object({
  sourceId: z.string().min(1),
  segments: z.array(StageSegmentSchema),
});

export const ExtractedCandidateSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  category: RequirementCategorySchema,
  quote: z.string().optional(),
  segmentId: z.string().optional(),
  statusHint: z.enum(['confirmed', 'unclear', 'missing']),
  reason: z.string().optional(),
  question: z.string().optional(),
  confidence: z.number().min(0).max(1).optional(),
  priority: PrioritySchema.optional(),
});

export const ExtractInputSchema = z.object({
  sourceId: z.string().min(1),
  redactedText: z.string().min(1),
  segments: z.array(StageSegmentSchema),
  templateHint: z.string().optional(),
  vagueTermFilter: VagueTermFilterSchema.default('auto'),
});
export const ExtractOutputSchema = z.object({
  sourceId: z.string().min(1),
  candidates: z.array(ExtractedCandidateSchema),
  mode: z.enum(['hybrid', 'local']),
  provider: z.string().optional(),
  model: z.string().nullable().optional(),
  tokensUsed: z.number().int().nonnegative().default(0),
  warnings: z.array(z.string()).default([]),
});

export const VerifiedClaimSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  category: RequirementCategorySchema,
  state: ClaimStateSchema,
  quote: z.string().optional(),
  quoteStart: z.number().int().nonnegative().optional(),
  quoteEnd: z.number().int().positive().optional(),
  segmentId: z.string().optional(),
  reason: z.string().optional(),
  question: z.string().optional(),
  priority: PrioritySchema.optional(),
  supportChecksPassed: z.boolean(),
  entailmentVerified: z.boolean().optional(),
  risky: z.boolean().default(false),
});

export const VerifyInputSchema = z.object({
  sourceId: z.string().min(1),
  originalText: z.string().min(1),
  candidates: z.array(ExtractedCandidateSchema),
});
export const VerifyOutputSchema = z.object({
  sourceId: z.string().min(1),
  verifiedClaims: z.array(VerifiedClaimSchema),
  rejectedCount: z.number().int().nonnegative(),
});

export const MapSlotsInputSchema = z.object({
  sourceId: z.string().min(1),
  originalText: z.string().min(1),
  vagueTermFilter: VagueTermFilterSchema.default('auto'),
  verifiedClaims: z.array(VerifiedClaimSchema),
});
export const MapSlotsOutputSchema = z.object({
  sourceId: z.string().min(1),
  mappedClaims: z.array(
    VerifiedClaimSchema.extend({
      slotId: z.string().min(1),
      ruleId: z.string().optional(),
    })
  ),
});

export const DetectConflictsInputSchema = z.object({
  sourceId: z.string().min(1),
  originalText: z.string().min(1),
  mappedClaims: MapSlotsOutputSchema.shape.mappedClaims,
});
export const DetectConflictsOutputSchema = z.object({
  sourceId: z.string().min(1),
  conflicts: MapSlotsOutputSchema.shape.mappedClaims,
});

export const DraftedQuestionSchema = z.object({
  id: z.string().min(1),
  sourceItemId: z.string().optional(),
  question: z.string().min(1),
  priority: PrioritySchema,
  sourceType: z.enum(['unclear', 'missing', 'conflicting']),
  relatedTerm: z.string().optional(),
});

export const DraftQuestionsInputSchema = z.object({
  claims: MapSlotsOutputSchema.shape.mappedClaims,
  conflicts: MapSlotsOutputSchema.shape.mappedClaims,
});
export const DraftQuestionsOutputSchema = z.object({
  questions: z.array(DraftedQuestionSchema),
});

export const JobProgressEventSchema = z.object({
  jobId: z.string().uuid(),
  state: JobStateSchema,
  currentStage: PipelineStageSchema.nullable(),
  attempt: z.number().int().nonnegative(),
  maxAttempts: z.number().int().positive(),
  runId: z.string().uuid().nullable().optional(),
  errorMessage: z.string().nullable().optional(),
  updatedAt: z.string(),
});
export type JobProgressEvent = z.infer<typeof JobProgressEventSchema>;
