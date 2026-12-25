import { Claim, Evidence, Relation, Slot, Source } from '@briefready/contracts';
import {
  findTightBudgetMatch,
  findTightTimelineMatch,
  isHighComplexityScope,
} from './ruleEngine';
import { deriveSlotState, DerivedSlotResult } from './stateMachine';

export interface TypedConflictOutput {
  slots: Slot[];
  claims: Claim[];
  evidences: Evidence[];
  relations: Relation[];
  derived: DerivedSlotResult[];
}

/**
 * Evaluates budget, timeline, and scope feasibility conflicts on typed slots,
 * reusing the existing parsers from `ruleEngine.ts`.
 */
export function evaluateTypedConflicts(params: {
  source: Source;
  confirmedCount: number;
}): TypedConflictOutput {
  const { source, confirmedCount } = params;
  const rawText = source.text;
  const highComplexity = isHighComplexityScope(rawText, confirmedCount);
  const tightBudget = findTightBudgetMatch(rawText);
  const tightTimeline = findTightTimelineMatch(rawText);

  const slots: Slot[] = [];
  const claims: Claim[] = [];
  const evidences: Evidence[] = [];
  const relations: Relation[] = [];
  const derived: DerivedSlotResult[] = [];
  const sourcesById = new Map<string, Source>([[source.id, source]]);

  if (highComplexity && tightBudget) {
    const slot: Slot = {
      id: 'slot-budget-scope',
      name: 'Budget vs. scope feasibility',
      category: 'Scope',
      singleValued: true,
      required: true,
      ruleId: 'CONFLICT-BUDGET-SCOPE',
    };
    const evBudget: Evidence = {
      id: 'ev-conflict-budget',
      sourceId: source.id,
      quote: tightBudget.quote,
      quoteStart: tightBudget.index,
      quoteEnd: tightBudget.index + tightBudget.quote.length,
    };
    const scopeClaim: Claim = {
      id: 'claim-scope-complex-budget',
      slotId: slot.id,
      title: 'Complex multi-feature scope',
      category: 'Scope',
      normalizedValue: 'complex-scope',
      provenance: source.provenance,
      evidenceIds: [],
    };
    const budgetClaim: Claim = {
      id: 'claim-budget-tight',
      slotId: slot.id,
      title: `Tight budget (${tightBudget.quote})`,
      category: 'Scope',
      normalizedValue: tightBudget.quote,
      provenance: source.provenance,
      evidenceIds: [evBudget.id],
    };
    const rel: Relation = {
      id: 'rel-conflict-budget-scope',
      type: 'contradicts',
      fromClaimId: budgetClaim.id,
      toClaimId: scopeClaim.id,
    };

    slots.push(slot);
    claims.push(scopeClaim, budgetClaim);
    evidences.push(evBudget);
    relations.push(rel);
    derived.push(
      deriveSlotState({
        slot,
        claims: [scopeClaim, budgetClaim],
        evidenceById: new Map([[evBudget.id, evBudget]]),
        sourcesById,
        relations: [rel],
      })
    );
  }

  if (highComplexity && tightTimeline) {
    const slot: Slot = {
      id: 'slot-timeline-scope',
      name: 'Timeline vs. scope feasibility',
      category: 'Timeline',
      singleValued: true,
      required: true,
      ruleId: 'CONFLICT-TIMELINE-SCOPE',
    };
    const evTimeline: Evidence = {
      id: 'ev-conflict-timeline',
      sourceId: source.id,
      quote: tightTimeline.quote,
      quoteStart: tightTimeline.index,
      quoteEnd: tightTimeline.index + tightTimeline.quote.length,
    };
    const scopeClaim: Claim = {
      id: 'claim-scope-complex-timeline',
      slotId: slot.id,
      title: 'Complex multi-feature scope',
      category: 'Timeline',
      normalizedValue: 'complex-scope',
      provenance: source.provenance,
      evidenceIds: [],
    };
    const timelineClaim: Claim = {
      id: 'claim-timeline-tight',
      slotId: slot.id,
      title: `Tight timeline (${tightTimeline.quote})`,
      category: 'Timeline',
      normalizedValue: tightTimeline.quote,
      provenance: source.provenance,
      evidenceIds: [evTimeline.id],
    };
    const rel: Relation = {
      id: 'rel-conflict-timeline-scope',
      type: 'contradicts',
      fromClaimId: timelineClaim.id,
      toClaimId: scopeClaim.id,
    };

    slots.push(slot);
    claims.push(scopeClaim, timelineClaim);
    evidences.push(evTimeline);
    relations.push(rel);
    derived.push(
      deriveSlotState({
        slot,
        claims: [scopeClaim, timelineClaim],
        evidenceById: new Map([[evTimeline.id, evTimeline]]),
        sourcesById,
        relations: [rel],
      })
    );
  }

  return { slots, claims, evidences, relations, derived };
}
