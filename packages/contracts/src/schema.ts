import { z } from 'zod';

export const MAX_RAW_TEXT_CHARS = 10_000;

export const RequirementStatusSchema = z.enum(['confirmed', 'unclear', 'missing']);
export type RequirementStatus = z.infer<typeof RequirementStatusSchema>;

export const PrioritySchema = z.enum(['high', 'medium', 'low']);
export type Priority = z.infer<typeof PrioritySchema>;

export const ProvenanceSchema = z.enum(['request', 'client_reply', 'user_note']);
export type Provenance = z.infer<typeof ProvenanceSchema>;

export const RequirementCategorySchema = z.enum([
  'Feature',
  'Design',
  'Timeline',
  'Scope',
  'Payments',
  'Fulfillment',
  'Content',
  'Technical',
  'General',
]);
export type RequirementCategory = z.infer<typeof RequirementCategorySchema>;

export const RequirementItemSchema = z.object({
  id: z.string(),
  title: z.string().min(1),
  status: RequirementStatusSchema,
  category: RequirementCategorySchema,
  quote: z.string().optional(),
  quoteStart: z.number().int().nonnegative().optional(),
  quoteEnd: z.number().int().nonnegative().optional(),
  reason: z.string().optional(),
  question: z.string().optional(),
  confidence: z.number().min(0).max(1).optional(),
  priority: PrioritySchema.optional(),
  edited: z.boolean().optional(),
  demotedFromConfirmed: z.boolean().optional(),
  provenance: ProvenanceSchema.optional(),
});
export type RequirementItem = z.infer<typeof RequirementItemSchema>;

export const DeliverableItemSchema = z.object({
  id: z.string(),
  sourceItemId: z.string().optional(),
  title: z.string().min(1),
  category: RequirementCategorySchema,
  sourceQuote: z.string().optional(),
  checked: z.boolean(),
});
export type DeliverableItem = z.infer<typeof DeliverableItemSchema>;

export const QuestionItemSchema = z.object({
  id: z.string(),
  sourceItemId: z.string().optional(),
  question: z.string().min(1),
  priority: PrioritySchema,
  sourceType: z.enum(['unclear', 'missing']),
  relatedTerm: z.string().optional(),
  included: z.boolean(),
});
export type QuestionItem = z.infer<typeof QuestionItemSchema>;

export const BriefAnalysisSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  projectTitle: z.string(),
  clientSummary: z.string(),
  rawText: z.string().min(1).max(MAX_RAW_TEXT_CHARS),
  items: z.array(RequirementItemSchema),
  deliverables: z.array(DeliverableItemSchema),
  questions: z.array(QuestionItemSchema),
  mode: z.enum(['hybrid', 'local']),
  warnings: z.array(z.string()),
  stats: z.object({
    confirmedCount: z.number().int().nonnegative(),
    unclearCount: z.number().int().nonnegative(),
    missingCount: z.number().int().nonnegative(),
    buzzwordsCaught: z.number().int().nonnegative(),
    demotedQuotes: z.number().int().nonnegative(),
    rejectedQuotes: z.number().int().nonnegative().optional(),
  }),
});
export type BriefAnalysis = z.infer<typeof BriefAnalysisSchema>;

export const VagueTermFilterSchema = z.enum(['auto', 'ecommerce', 'saas', 'marketing']);
export type VagueTermFilter = z.infer<typeof VagueTermFilterSchema>;

export const AnalyzeRequestSchema = z.object({
  rawText: z
    .string()
    .trim()
    .min(10, 'Please paste at least 10 characters of a client request.')
    .max(MAX_RAW_TEXT_CHARS, `Request text cannot exceed ${MAX_RAW_TEXT_CHARS.toLocaleString()} characters.`),
  templateHint: z.string().optional(),
  vagueTermFilter: VagueTermFilterSchema.optional(),
});

export const VagueTermVerdictSchema = z.object({
  term: z.string(),
  quoteStart: z.number().int().nonnegative(),
  quoteEnd: z.number().int().positive(),
  isFalsePositive: z.boolean(),
  confidence: z.number().min(0).max(1),
});
export type VagueTermVerdict = z.infer<typeof VagueTermVerdictSchema>;

/** Strict schema expected back from the LLM extractor before merge & quote verification. */
export const LLMExtractionSchema = z.object({
  projectTitle: z.string(),
  clientSummary: z.string(),
  confirmed: z.array(
    z.object({
      title: z.string(),
      category: RequirementCategorySchema,
      quote: z.string(),
    })
  ),
  unclear: z.array(
    z.object({
      title: z.string(),
      category: RequirementCategorySchema,
      quote: z.string(),
      reason: z.string(),
      question: z.string(),
      quoteStart: z.number().int().nonnegative(),
      quoteEnd: z.number().int().positive(),
      confidence: z.number().min(0).max(1),
      priority: PrioritySchema,
    })
  ),
  vagueTermVerdicts: z.array(VagueTermVerdictSchema),
  missing: z.array(
    z.object({
      title: z.string(),
      category: RequirementCategorySchema,
      reason: z.string(),
      question: z.string(),
      priority: PrioritySchema,
    })
  ),
});
export type LLMExtraction = z.infer<typeof LLMExtractionSchema>;
