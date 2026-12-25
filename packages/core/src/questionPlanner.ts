import {
  ClaimView,
  ConflictRecord,
  ProjectQuestion,
  QuestionType,
  SuggestedOption,
} from '@briefready/contracts';

export const MAX_ACTIVE_QUESTIONS_PER_BATCH = 7;

const VAGUE_TERM_OPTIONS: Array<{ match: RegExp; options: SuggestedOption[] }> = [
  {
    match: /\b(fast|quick|quickly|asap|snappy|performance|load)\b/i,
    options: [
      { id: 'opt-lcp-2s', label: 'Initial page load under 2 seconds', measurableCriteria: 'LCP < 2.0s on 4G' },
      { id: 'opt-api-500ms', label: 'API responses under 500ms (p95)', measurableCriteria: 'API p95 < 500ms' },
      { id: 'opt-both-perf', label: 'Both page load (< 2s) and API (< 500ms)', measurableCriteria: 'LCP < 2.0s & API p95 < 500ms' },
    ],
  },
  {
    match: /\b(user[- ]friendly|easy to use|simple to use|intuitive)\b/i,
    options: [
      { id: 'opt-wcag-aa', label: 'WCAG 2.1 AA accessibility & keyboard nav', measurableCriteria: '0 critical axe violations' },
      { id: 'opt-3click', label: 'Checkout / core flow in <= 3 steps', measurableCriteria: 'Core task <= 3 steps' },
    ],
  },
  {
    match: /\b(responsive|mobile[- ]friendly)\b/i,
    options: [
      { id: 'opt-bp-all', label: 'Mobile (375px), Tablet (768px), Desktop (1280px+)', measurableCriteria: 'No horizontal overflow at 375px–1440px' },
      { id: 'opt-mobile-first', label: 'Mobile-first responsive web + touch targets >= 44px', measurableCriteria: 'Touch targets >= 44x44px' },
    ],
  },
  {
    match: /\b(secure|security|reliable)\b/i,
    options: [
      { id: 'opt-tls-auth', label: 'HTTPS/TLS, CSRF protection, and role-based access', measurableCriteria: 'TLS + CSRF + RBAC enforced' },
      { id: 'opt-uptime-99', label: '99.9% uptime target with automated backups', measurableCriteria: 'Daily DB backups + health checks' },
    ],
  },
  {
    match: /\b(modern|sleek|high quality|polished)\b/i,
    options: [
      { id: 'opt-design-ref', label: 'Match 2–3 reference sites you share', measurableCriteria: 'Approved reference moodboard' },
      { id: 'opt-brand-kit', label: 'Follow existing brand guidelines & component kit', measurableCriteria: 'Brand colors/fonts signed off' },
    ],
  },
];

export function getAcceptanceCriteriaOptions(termOrTitle: string): SuggestedOption[] {
  for (const entry of VAGUE_TERM_OPTIONS) {
    if (entry.match.test(termOrTitle)) {
      return entry.options;
    }
  }
  return [
    { id: 'opt-define-metric', label: 'Define a measurable target metric' },
    { id: 'opt-defer-v2', label: 'Defer to Phase 2 / out of v1 scope' },
  ];
}

export interface PlannedQuestionDraft {
  relatedClaimIds: string[];
  relatedConflictIds: string[];
  questionText: string;
  questionType: QuestionType;
  priority: 'high' | 'medium' | 'low';
  blockingImpact: number;
  suggestedOptions: SuggestedOption[];
  requiredClarification: string;
  orderingReason: string;
  rankOrder: number;
}

/**
 * Ranks and deduplicates clarification questions by blocking impact,
 * capping each batch at 7 active questions with explainable ordering reasons (4.5).
 */
export function planClarificationQuestions(params: {
  claims: ClaimView[];
  conflicts: ConflictRecord[];
  existingQuestions: ProjectQuestion[];
}): PlannedQuestionDraft[] {
  const existingTexts = new Set(
    params.existingQuestions
      .filter((q) => q.status === 'OPEN' || q.status === 'SENT')
      .map((q) => q.questionText.trim().toLowerCase())
  );

  const candidates: Array<Omit<PlannedQuestionDraft, 'rankOrder'>> = [];

  // 1. Open conflicts have highest blocking impact (9–10)
  for (const conflict of params.conflicts) {
    if (conflict.status !== 'OPEN' && conflict.status !== 'NEEDS_CLARIFICATION') continue;
    const text = `We noticed conflicting requirements on ${conflict.slotId}: ${conflict.reason} Which option should we lock in for v1?`;
    if (existingTexts.has(text.toLowerCase())) continue;
    existingTexts.add(text.toLowerCase());
    candidates.push({
      relatedClaimIds: [conflict.claimAId, conflict.claimBId].filter((x): x is string => Boolean(x)),
      relatedConflictIds: [conflict.id],
      questionText: text,
      questionType: 'conflict',
      priority: 'high',
      blockingImpact: 10,
      suggestedOptions: [
        ...(conflict.evidenceAQuote
          ? [{ id: 'opt-a', label: `Keep "${conflict.evidenceAQuote}"` }]
          : []),
        ...(conflict.evidenceBQuote
          ? [{ id: 'opt-b', label: `Use "${conflict.evidenceBQuote}"` }]
          : []),
      ],
      requiredClarification: 'Resolve incompatible requirements before scoping.',
      orderingReason: 'Ranked #1 tier (impact 10/10): unresolved conflict blocks implementation scope.',
    });
  }

  // 2. Missing & Unresolved/Proposed claims
  for (const claim of params.claims) {
    if (claim.state === 'Confirmed' || claim.state === 'Rejected' || claim.state === 'Excluded') {
      continue;
    }

    const isMissing = claim.state === 'Missing';
    const isPaymentOrFulfillment =
      claim.category === 'Payments' || claim.category === 'Fulfillment' || claim.category === 'Scope';
    const blockingImpact = isMissing
      ? isPaymentOrFulfillment
        ? 9
        : 7
      : claim.state === 'Conflicting'
        ? 9
        : 6;

    const options = getAcceptanceCriteriaOptions(
      `${claim.title} ${claim.supportingEvidence[0]?.quote ?? ''}`
    );
    const questionType: QuestionType = isMissing
      ? 'missing_info'
      : options.some((o) => o.measurableCriteria)
        ? 'acceptance_criteria'
        : 'unclear_requirement';

    const quoteRef = claim.supportingEvidence[0]?.quote;
    const text = isMissing
      ? `For "${claim.title}", what specific decision or provider should we use?`
      : quoteRef
        ? `You mentioned "${quoteRef}" (${claim.title}) — which measurable target should we commit to?`
        : `Could you clarify "${claim.title}" so we can lock in acceptance criteria?`;

    if (existingTexts.has(text.toLowerCase())) continue;
    existingTexts.add(text.toLowerCase());

    candidates.push({
      relatedClaimIds: [claim.id],
      relatedConflictIds: claim.conflictIds,
      questionText: text,
      questionType,
      priority: blockingImpact >= 8 ? 'high' : blockingImpact >= 6 ? 'medium' : 'low',
      blockingImpact,
      suggestedOptions: options,
      requiredClarification: isMissing
        ? 'Missing required slot decision.'
        : 'Convert vague/unverified requirement into measurable acceptance criteria.',
      orderingReason:
        blockingImpact >= 8
          ? `High blocking impact (${blockingImpact}/10): critical ${claim.category} dependency.`
          : `Clarification impact (${blockingImpact}/10): needed to finalize ${claim.category} acceptance criteria.`,
    });
  }

  candidates.sort((a, b) => b.blockingImpact - a.blockingImpact);
  return candidates.slice(0, MAX_ACTIVE_QUESTIONS_PER_BATCH).map((item, idx) => ({
    ...item,
    rankOrder: idx + 1,
  }));
}
