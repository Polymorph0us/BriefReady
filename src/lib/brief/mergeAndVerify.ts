import {
  BriefAnalysis,
  BriefAnalysisSchema,
  LLMExtraction,
  RequirementItem,
  VagueTermVerdict,
  VagueTermFilter,
  VagueTermFilterSchema,
} from './schema';
import {
  buildDeliverablesFromConfirmed,
  buildQuestionsFromItems,
  detectConflictsByRules,
  extractConfirmedByRules,
  extractMissingByRules,
  extractUnclearByRules,
  extractUnparsedRequirementClausesAsUnclear,
  inferProjectTitle,
} from './ruleEngine';
import { isNegatedSpan } from './vagueTerms';

export const FALSE_POSITIVE_CONFIDENCE_THRESHOLD = 0.8;

function keepHighPriorityOnlyWithContext(
  rawText: string,
  priority: 'high' | 'medium' | 'low',
  title: string,
  question: string
): 'high' | 'medium' | 'low' {
  if (priority !== 'high') return priority;
  const contextPatterns = [
    /\b(payment|checkout|stripe|paypal|gateway|subscription|transaction)\b/i,
    /\b(security|secure|privacy|personal data|sensitive data|compliance|account|login)\b/i,
    /\b(photo|photography|image|copy|content|brand asset)\b/i,
    /\b(launch|deadline|deliver|date|timeline|milestone)\b/i,
    /\b(delivery|shipping|pickup|fulfillment)\b/i,
    /\b(budget|cost|price|pricing|quote)\b/i,
  ];
  const topicPattern = contextPatterns.find((pattern) => pattern.test(`${title} ${question}`));
  if (!topicPattern) return 'medium';

  const text = rawText.toLowerCase();
  const topicMatch = topicPattern.exec(text);
  if (!topicMatch) return 'medium';
  const start = Math.max(0, topicMatch.index - 70);
  const end = Math.min(text.length, topicMatch.index + topicMatch[0].length + 70);
  return /\b(critical|blocker|blocking|must[- ]have|essential|cannot launch without|legally required|urgent)\b/i.test(
    text.slice(start, end)
  )
    ? 'high'
    : 'medium';
}

function normalizeQuotesAndSpaces(value: string): string {
  return value
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ');
}

function findExactQuoteSpan(
  rawText: string,
  quote: string | undefined,
  claimedSpans: Array<{ start: number; end: number }> = []
): { start: number; end: number; exact: string } | null {
  if (!quote || quote.trim().length === 0) return null;

  // 1. Exact substring search, preferring an unclaimed occurrence when duplicates exist.
  let searchFrom = 0;
  let firstMatchIdx = -1;
  while (searchFrom <= rawText.length - quote.length) {
    const idx = rawText.indexOf(quote, searchFrom);
    if (idx === -1) break;
    if (firstMatchIdx === -1) firstMatchIdx = idx;
    const end = idx + quote.length;
    const overlaps = claimedSpans.some((s) => !(end <= s.start || idx >= s.end));
    if (!overlaps) {
      return { start: idx, end, exact: rawText.slice(idx, end) };
    }
    searchFrom = idx + 1;
  }

  if (firstMatchIdx !== -1) {
    return {
      start: firstMatchIdx,
      end: firstMatchIdx + quote.length,
      exact: rawText.slice(firstMatchIdx, firstMatchIdx + quote.length),
    };
  }

  // 2. Fallback: normalize smart quotes / curly apostrophes while still slicing rawText verbatim.
  const normRaw = normalizeQuotesAndSpaces(rawText);
  const normQuote = normalizeQuotesAndSpaces(quote.trim());
  if (normRaw.length === rawText.length) {
    const normIdx = normRaw.indexOf(normQuote);
    if (normIdx !== -1) {
      return {
        start: normIdx,
        end: normIdx + normQuote.length,
        exact: rawText.slice(normIdx, normIdx + normQuote.length),
      };
    }
  }

  return null;
}

function isHighConfidenceFalsePositive(
  rawText: string,
  quoteStart: number | undefined,
  quoteEnd: number | undefined,
  quote: string | undefined,
  verdicts: VagueTermVerdict[]
): boolean {
  if (quoteStart === undefined || quoteEnd === undefined || !quote) return false;
  const exactText = rawText.slice(quoteStart, quoteEnd);
  if (exactText !== quote) return false;

  return verdicts.some(
    (verdict) =>
      verdict.quoteStart === quoteStart &&
      verdict.quoteEnd === quoteEnd &&
      verdict.term.toLocaleLowerCase() === exactText.toLocaleLowerCase() &&
      verdict.isFalsePositive &&
      verdict.confidence >= FALSE_POSITIVE_CONFIDENCE_THRESHOLD
  );
}

/**
 * Merges rule-engine findings with optional LLM extraction and enforces
 * Zero Silent Assumptions: any Confirmed item lacking an exact verbatim
 * match in rawText is automatically demoted to Unclear.
 */
export function mergeAndVerifyBrief(params: {
  rawText: string;
  templateHint?: string;
  vagueTermFilter?: VagueTermFilter;
  llmExtraction?: LLMExtraction | null;
  warnings?: string[];
}): BriefAnalysis {
  const { rawText, templateHint, llmExtraction } = params;
  const parsedHintFilter = VagueTermFilterSchema.safeParse(templateHint);
  const vagueTermFilter =
    params.vagueTermFilter ?? (parsedHintFilter.success ? parsedHintFilter.data : 'auto');
  const warnings = [...(params.warnings ?? [])];

  const ruleUnclear = extractUnclearByRules(rawText, vagueTermFilter);
  const retainedRuleUnclear = llmExtraction
    ? ruleUnclear.items.filter(
        (item) =>
          !item.id.startsWith('unclear-rule-') ||
          !isHighConfidenceFalsePositive(
            rawText,
            item.quoteStart,
            item.quoteEnd,
            item.quote,
            llmExtraction.vagueTermVerdicts
          )
      )
    : ruleUnclear.items;
  const removedFalsePositiveCount = ruleUnclear.items.length - retainedRuleUnclear.length;
  const items: RequirementItem[] = [];
  const claimedSpans: Array<{ start: number; end: number }> = [];
  let demotedQuotes = 0;

  if (llmExtraction) {
    // 1. Verify every LLM Confirmed item against rawText verbatim.
    llmExtraction.confirmed.forEach((entry, idx) => {
      const span = findExactQuoteSpan(rawText, entry.quote, claimedSpans);
      if (span && isNegatedSpan(rawText, span.start, span.end)) return;
      if (span) {
        claimedSpans.push({ start: span.start, end: span.end });
        items.push({
          id: `conf-llm-${idx + 1}`,
          title: entry.title,
          status: 'confirmed',
          category: entry.category,
          quote: span.exact,
          quoteStart: span.start,
          quoteEnd: span.end,
          confidence: 1,
        });
      } else {
        demotedQuotes += 1;
        items.push({
          id: `demoted-llm-${idx + 1}`,
          title: entry.title,
          status: 'unclear',
          category: entry.category,
          quote: entry.quote,
          reason:
            'Demoted from Confirmed: quote did not match the original client text verbatim. Verify manually before scoping.',
          question: `Could you confirm whether "${entry.title}" is required in this release?`,
          confidence: 0.4,
          priority: 'medium',
          demotedFromConfirmed: true,
        });
      }
    });

    // 2. Add LLM unclear items (verifying quote spans when present).
    llmExtraction.unclear.forEach((entry, idx) => {
      const positionedQuote =
        rawText.slice(entry.quoteStart, entry.quoteEnd) === entry.quote
          ? { start: entry.quoteStart, end: entry.quoteEnd, exact: entry.quote }
          : null;
      const span = positionedQuote ?? findExactQuoteSpan(rawText, entry.quote);
      if (span && isNegatedSpan(rawText, span.start, span.end)) return;
      if (
        isHighConfidenceFalsePositive(
          rawText,
          span?.start,
          span?.end,
          span?.exact,
          llmExtraction.vagueTermVerdicts
        )
      ) {
        return;
      }
      items.push({
        id: `unclear-llm-${idx + 1}`,
        title: entry.title,
        status: 'unclear',
        category: entry.category,
        quote: span ? span.exact : entry.quote,
        quoteStart: span?.start,
        quoteEnd: span?.end,
        reason: entry.reason,
        question: entry.question,
        confidence: entry.confidence,
        priority: keepHighPriorityOnlyWithContext(rawText, entry.priority, entry.title, entry.question),
      });
    });

    // 3. Merge any rule-caught vague terms that don't overlap LLM unclear spans.
    for (const ruleItem of retainedRuleUnclear) {
      const overlaps = items.some(
        (existing) =>
          existing.status === 'unclear' &&
          existing.quoteStart !== undefined &&
          existing.quoteEnd !== undefined &&
          ruleItem.quoteStart !== undefined &&
          ruleItem.quoteEnd !== undefined &&
          !(ruleItem.quoteEnd <= existing.quoteStart || ruleItem.quoteStart >= existing.quoteEnd)
      );
      if (!overlaps) {
        items.push(ruleItem);
      }
    }

    // 4. Add LLM missing items, then merge non-overlapping deterministic missing checks (preserving templateHint).
    llmExtraction.missing.forEach((entry, idx) => {
      items.push({
        id: `missing-llm-${idx + 1}`,
        title: entry.title,
        status: 'missing',
        category: entry.category,
        reason: entry.reason,
        question: entry.question,
        priority: keepHighPriorityOnlyWithContext(rawText, entry.priority, entry.title, entry.question),
      });
    });

    const ruleMissing = extractMissingByRules(rawText, templateHint);
    const existingMissingCategories = new Set(
      items.filter((i) => i.status === 'missing').map((i) => i.category)
    );
    for (const ruleItem of ruleMissing) {
      if (!existingMissingCategories.has(ruleItem.category)) {
        items.push(ruleItem);
      }
    }
  } else {
    // Pure local rule engine mode
    const ruleConfirmed = extractConfirmedByRules(rawText, vagueTermFilter);
    const ruleMissing = extractMissingByRules(rawText, templateHint);

    // Final safety check on rule-confirmed items too
    for (const item of ruleConfirmed) {
      const span = findExactQuoteSpan(rawText, item.quote);
      if (span) {
        items.push({
          ...item,
          quote: span.exact,
          quoteStart: span.start,
          quoteEnd: span.end,
        });
      } else {
        demotedQuotes += 1;
        items.push({
          ...item,
          status: 'unclear',
          demotedFromConfirmed: true,
          reason: 'Quote verification failed — verify against raw text.',
          priority: 'medium',
        });
      }
    }

    const confirmedItems = items.filter((i) => i.status === 'confirmed');
    const unparsedClauses = extractUnparsedRequirementClausesAsUnclear(
      rawText,
      confirmedItems,
      ruleUnclear.items
    );

    items.push(...ruleUnclear.items, ...unparsedClauses, ...ruleMissing);
  }

  if (demotedQuotes > 0) {
    warnings.push(
      `${demotedQuotes} item(s) lacked an exact verbatim quote in the source text and were automatically demoted to Unclear.`
    );
  }

  const confirmedForConflicts = items.filter((i) => i.status === 'confirmed');
  const conflicts = detectConflictsByRules(rawText, confirmedForConflicts);
  for (const conflict of conflicts) {
    items.push(conflict);
  }

  const deliverables = buildDeliverablesFromConfirmed(items);
  const questions = buildQuestionsFromItems(items);

  const confirmedCount = items.filter((i) => i.status === 'confirmed').length;
  const unclearCount = items.filter((i) => i.status === 'unclear').length;
  const missingCount = items.filter((i) => i.status === 'missing').length;

  const projectTitle = llmExtraction?.projectTitle?.trim() || inferProjectTitle(rawText);
  const clientSummary =
    llmExtraction?.clientSummary?.trim() ||
    `Audited ${confirmedCount} confirmed requirement(s), ${unclearCount} unclear term(s), and ${missingCount} missing decision(s) directly from the client message.`;

  const payload: BriefAnalysis = {
    id: `brief-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
    projectTitle,
    clientSummary,
    rawText,
    items,
    deliverables,
    questions,
    mode: llmExtraction ? 'hybrid-llm' : 'local-rules',
    warnings,
    stats: {
      confirmedCount,
      unclearCount,
      missingCount,
      buzzwordsCaught: ruleUnclear.buzzwordsCaught - removedFalsePositiveCount,
      demotedQuotes,
    },
  };

  return BriefAnalysisSchema.parse(payload);
}
