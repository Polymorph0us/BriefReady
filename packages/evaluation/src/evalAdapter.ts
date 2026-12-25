import { BriefAnalysis, VagueTermFilter } from '@briefready/contracts';
import { ClaimState, Source } from '@briefready/contracts';
import { evaluateDecisionCatalogue } from '@briefready/core';
import { evaluateTypedConflicts } from '@briefready/core';
import { isVerbatimEvidence } from '@briefready/core';

export interface AdaptedPrediction {
  slotId: string;
  state: ClaimState;
  quote?: string;
  ruleId?: string;
}

export interface AdaptedBriefEvaluation {
  predictions: AdaptedPrediction[];
  unsupportedConfirmedCount: number;
}

const MISSING_CATEGORY_TO_SLOT: Record<string, { slotId: string; ruleId: string }> = {
  Payments: { slotId: 'slot-payment', ruleId: 'RULE-ECOM-PAYMENT' },
  Fulfillment: { slotId: 'slot-delivery', ruleId: 'RULE-ECOM-DELIVERY' },
  Technical: { slotId: 'slot-auth', ruleId: 'RULE-WEB-AUTH' },
  Content: { slotId: 'slot-content', ruleId: 'RULE-WEB-CONTENT' },
  Timeline: { slotId: 'slot-deadline', ruleId: 'RULE-WEB-DEADLINE' },
  Scope: { slotId: 'slot-budget', ruleId: 'RULE-WEB-BUDGET' },
};

/**
 * Adapts current BriefAnalysis output into Phase 1 typed state predictions
 * so rules, model, hybrid, and plain-prompt outputs can be evaluated uniformly.
 */
export function adaptBriefToPhase1(
  brief: BriefAnalysis,
  source: Source,
  filter: VagueTermFilter = 'auto'
): AdaptedBriefEvaluation {
  const predictions: AdaptedPrediction[] = [];
  const sourcesById = new Map<string, Source>([[source.id, source]]);
  let unsupportedConfirmedCount = 0;

  for (const item of brief.items) {
    if (item.id.startsWith('conflict-')) {
      predictions.push({
        slotId: item.id === 'conflict-budget-scope' ? 'slot-budget-scope' : 'slot-timeline-scope',
        state: 'Conflicting',
        quote: item.quote,
        ruleId: item.id.toUpperCase(),
      });
      continue;
    }

    if (item.status === 'confirmed') {
      const hasVerbatim =
        item.quote !== undefined &&
        item.quoteStart !== undefined &&
        item.quoteEnd !== undefined &&
        isVerbatimEvidence(
          {
            id: `ev-${item.id}`,
            sourceId: source.id,
            quote: item.quote,
            quoteStart: item.quoteStart,
            quoteEnd: item.quoteEnd,
          },
          sourcesById
        );
      if (!hasVerbatim) unsupportedConfirmedCount += 1;
      predictions.push({
        slotId: `slot-${item.category.toLowerCase()}-${item.id}`,
        state: hasVerbatim ? 'Confirmed' : 'Unclear',
        quote: item.quote,
      });
      continue;
    }

    if (item.status === 'unclear') {
      predictions.push({
        slotId: `slot-${item.category.toLowerCase()}-${item.id}`,
        state: 'Unclear',
        quote: item.quote,
      });
      continue;
    }

    if (item.status === 'missing') {
      const mapped = MISSING_CATEGORY_TO_SLOT[item.category];
      predictions.push({
        slotId: mapped?.slotId ?? `slot-missing-${item.id}`,
        state: 'Missing',
        ruleId: mapped?.ruleId,
      });
    }
  }

  // Ensure catalogue rules are represented with explicit ruleIds
  const catalogueMissing = evaluateDecisionCatalogue(source.text, filter);
  const existingSlots = new Set(predictions.map((p) => p.slotId));
  for (const m of catalogueMissing) {
    if (!existingSlots.has(m.slot.id)) {
      predictions.push({
        slotId: m.slot.id,
        state: 'Missing',
        ruleId: m.ruleId,
      });
    }
  }

  // Include typed conflicts if not already emitted
  const typedConflicts = evaluateTypedConflicts({
    source,
    confirmedCount: brief.stats.confirmedCount,
  });
  for (const c of typedConflicts.derived) {
    if (!predictions.some((p) => p.slotId === c.slotId)) {
      predictions.push({
        slotId: c.slotId,
        state: c.state,
        ruleId: c.ruleId,
      });
    }
  }

  return { predictions, unsupportedConfirmedCount };
}
