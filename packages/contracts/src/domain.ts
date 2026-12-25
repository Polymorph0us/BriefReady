import { z } from 'zod';
import {
  ProvenanceSchema,
  RequirementCategorySchema,
  VagueTermFilterSchema,
} from './schema';

export const ClaimStateSchema = z.enum([
  'Confirmed',
  'Unclear',
  'Conflicting',
  'Excluded',
  'Missing',
]);
export type ClaimState = z.infer<typeof ClaimStateSchema>;

export const SourceSchema = z.object({
  id: z.string().min(1),
  provenance: ProvenanceSchema,
  text: z.string().min(1),
  receivedAt: z.string().optional(),
  author: z.string().optional(),
});
export type Source = z.infer<typeof SourceSchema>;

export const SegmentSchema = z.object({
  id: z.string().min(1),
  sourceId: z.string().min(1),
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
  text: z.string().min(1),
});
export type Segment = z.infer<typeof SegmentSchema>;

export const EvidenceSchema = z.object({
  id: z.string().min(1),
  sourceId: z.string().min(1),
  segmentId: z.string().optional(),
  quote: z.string().min(1),
  quoteStart: z.number().int().nonnegative(),
  quoteEnd: z.number().int().positive(),
  isNegated: z.boolean().optional(),
  isVague: z.boolean().optional(),
});
export type Evidence = z.infer<typeof EvidenceSchema>;

export const SlotSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: RequirementCategorySchema,
  singleValued: z.boolean().default(false),
  required: z.boolean().default(false),
  ruleId: z.string().optional(),
});
export type Slot = z.infer<typeof SlotSchema>;

export const ClaimSchema = z.object({
  id: z.string().min(1),
  slotId: z.string().min(1),
  title: z.string().min(1),
  category: RequirementCategorySchema,
  normalizedValue: z.string().optional(),
  provenance: ProvenanceSchema,
  evidenceIds: z.array(z.string()),
  reason: z.string().optional(),
  question: z.string().optional(),
  vague: z.boolean().optional(),
});
export type Claim = z.infer<typeof ClaimSchema>;

export const RelationTypeSchema = z.enum([
  'supports',
  'contradicts',
  'clarifies',
  'supersedes',
  'excludes',
]);
export type RelationType = z.infer<typeof RelationTypeSchema>;

export const RelationSchema = z.object({
  id: z.string().min(1),
  type: RelationTypeSchema,
  fromClaimId: z.string().min(1),
  toClaimId: z.string().min(1),
});
export type Relation = z.infer<typeof RelationSchema>;

export const LabelledExpectationSchema = z.object({
  slotId: z.string().min(1),
  state: ClaimStateSchema,
  quote: z.string().optional(),
  ruleId: z.string().optional(),
});
export type LabelledExpectation = z.infer<typeof LabelledExpectationSchema>;

export const LabelledCaseSchema = z.object({
  id: z.string().min(1),
  split: z.enum(['tuning', 'holdout', 'test']),
  templateHint: VagueTermFilterSchema.default('auto'),
  sources: z.array(SourceSchema).min(1),
  expected: z.array(LabelledExpectationSchema),
});
export type LabelledCase = z.infer<typeof LabelledCaseSchema>;
