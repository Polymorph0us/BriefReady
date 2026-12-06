import {
  BriefAnalysis,
  BriefAnalysisSchema,
  LLMExtraction,
  RequirementItem,
} from './schema';
import {
  buildDeliverablesFromConfirmed,
  buildQuestionsFromItems,
  extractConfirmedByRules,
  extractMissingByRules,
  extractUnclearByRules,
  extractUnparsedRequirementClausesAsUnclear,
  inferProjectTitle,
} from './ruleEngine';

function findExactQuoteSpan(
  rawText: string,
  quote: string | undefined
): { start: number; end: number; exact: string } | null {
  if (!quote || quote.trim().length === 0) return null;
  const idx = rawText.indexOf(quote);
  if (idx === -1) return null;
  return {
    start: idx,
    end: idx + quote.length,
    exact: rawText.slice(idx, idx + quote.length),
  };
}

/**
 * Merges rule-engine findings with optional LLM extraction and enforces
 * Zero Silent Assumptions: any Confirmed item lacking an exact verbatim
 * match in rawText is automatically demoted to Unclear.
 */
export function mergeAndVerifyBrief(params: {
  rawText: string;
  templateHint?: string;
  llmExtraction?: LLMExtraction | null;
  warnings?: string[];
}): BriefAnalysis {
  const { rawText, templateHint, llmExtraction } = params;
  const warnings = [...(params.warnings ?? [])];

  const ruleUnclear = extractUnclearByRules(rawText);
  const items: RequirementItem[] = [];
  let demotedQuotes = 0;

  if (llmExtraction) {
    // 1. Verify every LLM Confirmed item against rawText verbatim.
    llmExtraction.confirmed.forEach((entry, idx) => {
      const span = findExactQuoteSpan(rawText, entry.quote);
      if (span) {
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
          priority: 'high',
          demotedFromConfirmed: true,
        });
      }
    });

    // 2. Add LLM unclear items (verifying quote spans when present).
    llmExtraction.unclear.forEach((entry, idx) => {
      const span = findExactQuoteSpan(rawText, entry.quote);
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
        priority: entry.priority,
      });
    });

    // 3. Merge any rule-caught vague terms that don't overlap LLM unclear spans.
    for (const ruleItem of ruleUnclear.items) {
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
        priority: entry.priority,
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
    const ruleConfirmed = extractConfirmedByRules(rawText);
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
          priority: 'high',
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
      buzzwordsCaught: ruleUnclear.buzzwordsCaught,
      demotedQuotes,
    },
  };

  return BriefAnalysisSchema.parse(payload);
}
