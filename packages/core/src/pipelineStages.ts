import { z } from 'zod';
import {
  DetectConflictsInputSchema,
  DetectConflictsOutputSchema,
  DraftQuestionsInputSchema,
  DraftQuestionsOutputSchema,
  ExtractInputSchema,
  ExtractOutputSchema,
  MapSlotsInputSchema,
  MapSlotsOutputSchema,
  PIPELINE_VERSION_V1,
  PipelineStage,
  SegmentInputSchema,
  SegmentOutputSchema,
  VerifyInputSchema,
  VerifyOutputSchema,
} from '@briefready/contracts';
import { detectVagueTerms, isNegatedSpan } from './vagueTerms';
import {
  detectConflictsByRules,
  extractConfirmedByRules,
  extractUnparsedRequirementClausesAsUnclear,
} from './ruleEngine';
import { findExactQuoteSpan } from './mergeAndVerify';
import { extractWithLLM } from './llmExtractor';
import { AIGateway, defaultAIGateway } from './aiGateway';
import { runSupportChecks } from './supportChecks';
import { ExternalEntailmentFn, verifyEntailment } from './entailmentVerifier';
import { redactSensitiveText } from './redaction';
import { evaluateDecisionCatalogue } from './decisionCatalogue';
import { evaluateTypedConflicts } from './typedConflicts';

export const PIPELINE_VERSIONS = {
  pipelineVersion: PIPELINE_VERSION_V1,
  promptVersion: 'p3-prompt-v1',
  outputSchemaVersion: 'p3-schema-v1',
  rulesVersion: 'p3-rules-v1',
} as const;

export type StageLogger = (stage: PipelineStage, meta: Record<string, unknown>) => void;

const defaultLogger: StageLogger = () => {};

/** Stage 1: Segment — splits source text into non-overlapping sentence/clause segments with exact offsets. */
export function runSegmentStage(
  rawInput: z.input<typeof SegmentInputSchema>,
  log: StageLogger = defaultLogger
): z.infer<typeof SegmentOutputSchema> {
  const input = SegmentInputSchema.parse(rawInput);
  const segments: Array<{ id: string; start: number; end: number; text: string }> = [];

  const regex = /[^.!?\n]+(?:[.!?]+|\n|$)/g;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(input.text)) !== null) {
    const raw = match[0];
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const leadingWs = raw.indexOf(trimmed);
    const start = match.index + leadingWs;
    const end = start + trimmed.length;
    idx += 1;
    segments.push({
      id: `seg-${idx}`,
      start,
      end,
      text: input.text.slice(start, end),
    });
  }

  if (segments.length === 0 && input.text.trim().length > 0) {
    const trimmed = input.text.trim();
    const start = input.text.indexOf(trimmed);
    segments.push({
      id: 'seg-1',
      start,
      end: start + trimmed.length,
      text: trimmed,
    });
  }

  const output = SegmentOutputSchema.parse({ sourceId: input.sourceId, segments });
  log('segment', { sourceId: input.sourceId, segmentCount: output.segments.length });
  return output;
}

function findSegmentForQuote(
  segments: Array<{ id: string; start: number; end: number; text: string }>,
  text: string,
  quote?: string
): string | undefined {
  if (!quote) return undefined;
  const idx = text.toLowerCase().indexOf(quote.trim().toLowerCase());
  if (idx < 0) return undefined;
  const seg = segments.find((s) => idx >= s.start && idx < s.end);
  return seg?.id;
}

/** Stage 2: Extract — produces candidate claims from redacted text and segments. */
export async function runExtractStage(
  rawInput: z.input<typeof ExtractInputSchema>,
  deps?: {
    llmExtractor?: typeof extractWithLLM;
    gateway?: AIGateway;
    signal?: AbortSignal;
    log?: StageLogger;
  }
): Promise<z.infer<typeof ExtractOutputSchema>> {
  const input = ExtractInputSchema.parse(rawInput);
  const log = deps?.log ?? defaultLogger;

  const gatewayRes = deps?.llmExtractor
    ? await (async () => {
        const res = await deps.llmExtractor!(input.redactedText, input.vagueTermFilter);
        return {
          extraction: res.extraction,
          provider: res.extraction ? 'groq' : 'local-rules',
          model: res.extraction ? process.env.LLM_MODEL || 'openai/gpt-oss-20b' : null,
          tokensUsed: 0,
          warnings: res.warning ? [res.warning] : [],
        };
      })()
    : await (deps?.gateway ?? defaultAIGateway).extract({
        rawText: input.redactedText,
        vagueTermFilter: input.vagueTermFilter,
        signal: deps?.signal,
      });

  const candidates: Array<z.infer<typeof ExtractOutputSchema>['candidates'][number]> = [];
  const warnings = [...gatewayRes.warnings];

  if (gatewayRes.extraction) {
    gatewayRes.extraction.confirmed.forEach((c, idx) => {
      candidates.push({
        id: `cand-conf-${idx + 1}`,
        title: c.title,
        category: c.category,
        quote: c.quote,
        segmentId: findSegmentForQuote(input.segments, input.redactedText, c.quote),
        statusHint: 'confirmed',
        confidence: 1,
      });
    });

    gatewayRes.extraction.unclear.forEach((u, idx) => {
      candidates.push({
        id: `cand-unc-${idx + 1}`,
        title: u.title,
        category: u.category,
        quote: u.quote,
        segmentId: findSegmentForQuote(input.segments, input.redactedText, u.quote),
        statusHint: 'unclear',
        reason: u.reason,
        question: u.question,
        confidence: u.confidence,
        priority: u.priority,
      });
    });
  } else {
    const ruleConfirmed = extractConfirmedByRules(input.redactedText, input.vagueTermFilter);
    ruleConfirmed.forEach((c, idx) => {
      candidates.push({
        id: `cand-rule-conf-${idx + 1}`,
        title: c.title,
        category: c.category,
        quote: c.quote,
        segmentId: findSegmentForQuote(input.segments, input.redactedText, c.quote),
        statusHint: 'confirmed',
        confidence: c.confidence ?? 0.9,
      });
    });

    const vague = detectVagueTerms(input.redactedText, input.vagueTermFilter);
    vague.forEach((v, idx) => {
      candidates.push({
        id: `cand-rule-unc-${idx + 1}`,
        title: v.whatToDefine,
        category: v.category,
        quote: v.quote,
        segmentId: findSegmentForQuote(input.segments, input.redactedText, v.quote),
        statusHint: 'unclear',
        reason: `"${v.quote}" is subjective — ${v.whatToDefine}.`,
        question: v.question,
        confidence: v.confidence,
        priority: v.priority,
      });
    });

    const unparsed = extractUnparsedRequirementClausesAsUnclear(
      input.redactedText,
      ruleConfirmed,
      []
    );
    unparsed.forEach((u, idx) => {
      candidates.push({
        id: `cand-rule-unparsed-${idx + 1}`,
        title: u.title,
        category: u.category,
        quote: u.quote,
        segmentId: findSegmentForQuote(input.segments, input.redactedText, u.quote),
        statusHint: 'unclear',
        reason: u.reason,
        question: u.question,
        confidence: u.confidence,
        priority: u.priority,
      });
    });
  }

  const output = ExtractOutputSchema.parse({
    sourceId: input.sourceId,
    candidates,
    mode: gatewayRes.extraction ? 'hybrid' : 'local',
    provider: gatewayRes.provider,
    model: gatewayRes.model,
    tokensUsed: gatewayRes.tokensUsed,
    warnings,
  });

  log('extract', {
    sourceId: input.sourceId,
    mode: output.mode,
    candidateCount: output.candidates.length,
  });
  return output;
}

/** Stage 3: Verify — enforces verbatim span, deterministic support checks (3.4), and entailment (3.5). */
export async function runVerifyStage(
  rawInput: z.input<typeof VerifyInputSchema>,
  deps?: StageLogger | { log?: StageLogger; externalVerifier?: ExternalEntailmentFn }
): Promise<z.infer<typeof VerifyOutputSchema>> {
  const input = VerifyInputSchema.parse(rawInput);
  const log = typeof deps === 'function' ? deps : deps?.log ?? defaultLogger;
  const externalVerifier = typeof deps === 'function' ? undefined : deps?.externalVerifier;

  const verifiedClaims: Array<z.infer<typeof VerifyOutputSchema>['verifiedClaims'][number]> = [];
  const claimedSpans: Array<{ start: number; end: number }> = [];
  let rejectedCount = 0;

  for (const cand of input.candidates) {
    if (cand.statusHint === 'confirmed') {
      const span = findExactQuoteSpan(input.originalText, cand.quote, claimedSpans);
      if (!span) {
        rejectedCount += 1;
        continue;
      }

      const support = runSupportChecks({
        claimTitle: cand.title,
        quote: span.exact,
        originalText: input.originalText,
        quoteStart: span.start,
        quoteEnd: span.end,
      });

      if (!support.supported) {
        if (support.reasons.includes('hedging_uncertainty')) {
          verifiedClaims.push({
            id: cand.id,
            title: cand.title,
            category: cand.category,
            state: 'Unclear',
            quote: span.exact,
            quoteStart: span.start,
            quoteEnd: span.end,
            segmentId: cand.segmentId,
            reason: 'Tentative/hedged language in source; requires client confirmation.',
            question: `Could you confirm whether "${cand.title}" is definitely in scope?`,
            priority: 'medium',
            supportChecksPassed: false,
            risky: true,
          });
        } else {
          rejectedCount += 1;
        }
        continue;
      }

      const isRuleExtracted = cand.id.startsWith('cand-rule-conf-');
      const entailment = isRuleExtracted
        ? { risky: false, verified: true, reason: 'Deterministic rule match.' }
        : await verifyEntailment({
            claimTitle: cand.title,
            quote: span.exact,
            category: cand.category,
            externalVerifier,
          });

      if (entailment.risky && !entailment.verified) {
        rejectedCount += 1;
        continue;
      }

      claimedSpans.push({ start: span.start, end: span.end });
      verifiedClaims.push({
        id: cand.id,
        title: cand.title,
        category: cand.category,
        state: 'Confirmed',
        quote: span.exact,
        quoteStart: span.start,
        quoteEnd: span.end,
        segmentId: cand.segmentId,
        supportChecksPassed: true,
        entailmentVerified: entailment.verified,
        risky: entailment.risky,
      });
    } else {
      const span = cand.quote ? findExactQuoteSpan(input.originalText, cand.quote) : null;
      if (span && isNegatedSpan(input.originalText, span.start, span.end)) {
        continue;
      }
      verifiedClaims.push({
        id: cand.id,
        title: cand.title,
        category: cand.category,
        state: 'Unclear',
        quote: span ? span.exact : cand.quote,
        quoteStart: span?.start,
        quoteEnd: span?.end,
        segmentId: cand.segmentId,
        reason: cand.reason,
        question: cand.question,
        priority: cand.priority,
        supportChecksPassed: Boolean(span),
        risky: false,
      });
    }
  }

  const output = VerifyOutputSchema.parse({
    sourceId: input.sourceId,
    verifiedClaims,
    rejectedCount,
  });
  log('verify', {
    sourceId: input.sourceId,
    verifiedCount: output.verifiedClaims.length,
    rejectedCount,
  });
  return output;
}

/** Stage 4: Map Slots — maps verified claims to slots and evaluates Decision Catalogue for Missing slots. */
export function runMapSlotsStage(
  rawInput: z.input<typeof MapSlotsInputSchema>,
  log: StageLogger = defaultLogger
): z.infer<typeof MapSlotsOutputSchema> {
  const input = MapSlotsInputSchema.parse(rawInput);
  const mappedClaims: Array<z.infer<typeof MapSlotsOutputSchema>['mappedClaims'][number]> =
    input.verifiedClaims.map((claim, idx) => ({
      ...claim,
      slotId: `slot-${claim.category.toLowerCase()}-${idx + 1}`,
    }));

  const missing = evaluateDecisionCatalogue(input.originalText, input.vagueTermFilter);
  for (const m of missing) {
    mappedClaims.push({
      id: `missing-${m.ruleId.toLowerCase()}`,
      title: m.slot.name,
      category: m.slot.category,
      state: 'Missing',
      reason: m.reason,
      question: m.question,
      priority: m.priority,
      supportChecksPassed: true,
      risky: false,
      slotId: m.slot.id,
      ruleId: m.ruleId,
    });
  }

  const output = MapSlotsOutputSchema.parse({
    sourceId: input.sourceId,
    mappedClaims,
  });
  log('map_slots', { sourceId: input.sourceId, mappedCount: output.mappedClaims.length });
  return output;
}

/** Stage 5: Detect Conflicts — evaluates typed budget, timeline, and scope conflicts. */
export function runDetectConflictsStage(
  rawInput: z.input<typeof DetectConflictsInputSchema>,
  log: StageLogger = defaultLogger
): z.infer<typeof DetectConflictsOutputSchema> {
  const input = DetectConflictsInputSchema.parse(rawInput);
  const confirmedCount = input.mappedClaims.filter((c) => c.state === 'Confirmed').length;

  const typed = evaluateTypedConflicts({
    source: { id: input.sourceId, provenance: 'request', text: input.originalText },
    confirmedCount,
  });

  const ruleConflicts = detectConflictsByRules(
    input.originalText,
    input.mappedClaims
      .filter((c) => c.state === 'Confirmed')
      .map((c) => ({
        id: c.id,
        title: c.title,
        status: 'confirmed' as const,
        category: c.category,
        quote: c.quote,
        quoteStart: c.quoteStart,
        quoteEnd: c.quoteEnd,
      }))
  );

  const conflicts: Array<z.infer<typeof DetectConflictsOutputSchema>['conflicts'][number]> =
    typed.derived.map((d, idx) => {
      const ruleMatch = ruleConflicts[idx];
      return {
        id: ruleMatch?.id ?? `conflict-${d.slotId}`,
        title: ruleMatch?.title ?? d.reason,
        category: d.slotId.includes('timeline') ? 'Timeline' : 'Scope',
        state: 'Conflicting',
        quote: ruleMatch?.quote,
        quoteStart: ruleMatch?.quoteStart,
        quoteEnd: ruleMatch?.quoteEnd,
        reason: ruleMatch?.reason ?? d.reason,
        question: ruleMatch?.question,
        priority: 'high',
        supportChecksPassed: true,
        risky: true,
        slotId: d.slotId,
        ruleId: d.ruleId,
      };
    });

  const output = DetectConflictsOutputSchema.parse({
    sourceId: input.sourceId,
    conflicts,
  });
  log('detect_conflicts', { sourceId: input.sourceId, conflictCount: output.conflicts.length });
  return output;
}

/** Stage 6: Draft Questions — builds prioritized, deduplicated client follow-up questions. */
export function runDraftQuestionsStage(
  rawInput: z.input<typeof DraftQuestionsInputSchema>,
  log: StageLogger = defaultLogger
): z.infer<typeof DraftQuestionsOutputSchema> {
  const input = DraftQuestionsInputSchema.parse(rawInput);
  const seen = new Set<string>();
  const questions: Array<z.infer<typeof DraftQuestionsOutputSchema>['questions'][number]> = [];

  const all = [...input.conflicts, ...input.claims].filter(
    (c) => (c.state === 'Unclear' || c.state === 'Missing' || c.state === 'Conflicting') && c.question
  );

  for (const item of all) {
    const normalized = item.question!.trim().toLowerCase();
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    questions.push({
      id: `q-${questions.length + 1}`,
      sourceItemId: item.id,
      question: item.question!,
      priority: item.priority ?? 'medium',
      sourceType:
        item.state === 'Conflicting'
          ? 'conflicting'
          : item.state === 'Missing'
            ? 'missing'
            : 'unclear',
      relatedTerm: item.quote ?? item.title,
    });
  }

  const output = DraftQuestionsOutputSchema.parse({ questions });
  log('draft_questions', { questionCount: output.questions.length });
  return output;
}

export interface PipelineRunResult {
  segments: z.infer<typeof SegmentOutputSchema>['segments'];
  extract: z.infer<typeof ExtractOutputSchema>;
  verify: z.infer<typeof VerifyOutputSchema>;
  mapSlots: z.infer<typeof MapSlotsOutputSchema>;
  detectConflicts: z.infer<typeof DetectConflictsOutputSchema>;
  draftQuestions: z.infer<typeof DraftQuestionsOutputSchema>;
}

/** Runs all 6 pipeline stages sequentially with strict contract validation at each boundary. */
export async function runAnalysisPipeline(params: {
  sourceId: string;
  text: string;
  templateHint?: string;
  vagueTermFilter?: 'auto' | 'ecommerce' | 'saas' | 'marketing';
  onStage?: (stage: PipelineStage) => Promise<void> | void;
  llmExtractor?: typeof extractWithLLM;
  log?: StageLogger;
}): Promise<PipelineRunResult> {
  const filter = params.vagueTermFilter ?? 'auto';
  const log = params.log ?? defaultLogger;

  await params.onStage?.('segment');
  const segOut = runSegmentStage({ sourceId: params.sourceId, text: params.text }, log);
  const { redactedText } = redactSensitiveText(params.text);

  await params.onStage?.('extract');
  const extractOut = await runExtractStage(
    {
      sourceId: params.sourceId,
      redactedText,
      segments: segOut.segments,
      templateHint: params.templateHint,
      vagueTermFilter: filter,
    },
    { llmExtractor: params.llmExtractor, log }
  );

  await params.onStage?.('verify');
  const verifyOut = await runVerifyStage(
    {
      sourceId: params.sourceId,
      originalText: params.text,
      candidates: extractOut.candidates,
    },
    log
  );

  await params.onStage?.('map_slots');
  const mapOut = runMapSlotsStage(
    {
      sourceId: params.sourceId,
      originalText: params.text,
      vagueTermFilter: filter,
      verifiedClaims: verifyOut.verifiedClaims,
    },
    log
  );

  await params.onStage?.('detect_conflicts');
  const conflictOut = runDetectConflictsStage(
    {
      sourceId: params.sourceId,
      originalText: params.text,
      mappedClaims: mapOut.mappedClaims,
    },
    log
  );

  await params.onStage?.('draft_questions');
  const questionsOut = runDraftQuestionsStage(
    {
      claims: mapOut.mappedClaims,
      conflicts: conflictOut.conflicts,
    },
    log
  );

  return {
    segments: segOut.segments,
    extract: extractOut,
    verify: verifyOut,
    mapSlots: mapOut,
    detectConflicts: conflictOut,
    draftQuestions: questionsOut,
  };
}
