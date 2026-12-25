import { ClaimView, ProjectQuestion, ReplyChangeProposal } from '@briefready/contracts';
import { findExactQuoteSpan } from './mergeAndVerify';
import { runSupportChecks } from './supportChecks';
import { runSegmentStage } from './pipelineStages';

export interface ProposedReplyDelta {
  questionId: string | null;
  targetClaimId: string | null;
  slotId: string;
  previousValue: string | null;
  proposedValue: string;
  changeType: 'confirm' | 'clarify' | 'modify' | 'exclude' | 'add';
  supportingQuote: string;
  quoteStart: number;
  quoteEnd: number;
  explanation: string;
  validationResult: { supported: boolean; reasons: string[] };
}

export interface DetectedConflictDelta {
  slotId: string;
  comparisonType: 'typed' | 'semantic';
  reason: string;
  claimAId: string | null;
  claimBId: string | null;
  evidenceAQuote: string | null;
  evidenceBQuote: string | null;
}

const NUMBER_EXTRACT_RE = /(?:\$\s*|(?:\u20B9|Rs\.?|INR)\s*)?\b\d[\d,]*(?:\.\d+)?\b/gi;

/**
 * Generates human-reviewable ReplyChangeProposals from a client reply (4.6).
 * Critical rule: Never directly modifies confirmed ledger data.
 */
export function generateReplyProposals(params: {
  replySourceId: string;
  replyText: string;
  existingClaims: ClaimView[];
  openQuestions: ProjectQuestion[];
}): ProposedReplyDelta[] {
  const segs = runSegmentStage({ sourceId: params.replySourceId, text: params.replyText }).segments;
  const proposals: ProposedReplyDelta[] = [];

  for (const seg of segs) {
    const segLower = seg.text.toLowerCase();

    // Try matching against an open question or existing claim
    const matchedQuestion = params.openQuestions.find((q) => {
      if (q.status === 'ANSWERED' || q.status === 'DISMISSED') return false;
      const keywords = q.questionText
        .toLowerCase()
        .split(/\W+/)
        .filter((w) => w.length > 4);
      return keywords.some((kw) => segLower.includes(kw));
    });

    const targetClaim =
      (matchedQuestion?.relatedClaimIds[0]
        ? params.existingClaims.find((c) => c.id === matchedQuestion.relatedClaimIds[0])
        : undefined) ??
      params.existingClaims.find((c) => {
        const titleWords = c.title
          .toLowerCase()
          .split(/\W+/)
          .filter((w) => w.length > 4);
        return titleWords.some((w) => segLower.includes(w));
      });

    const isNegated = /\b(no|not|skip|drop|exclude|remove|without|don't|don\u2019t)\b/i.test(seg.text);
    const changeType: ProposedReplyDelta['changeType'] = isNegated
      ? 'exclude'
      : targetClaim?.state === 'Confirmed'
        ? 'modify'
        : targetClaim
          ? 'confirm'
          : 'add';

    const span = findExactQuoteSpan(params.replyText, seg.text) ?? {
      start: seg.start,
      end: seg.end,
      exact: seg.text,
    };

    const support = runSupportChecks({
      claimTitle: seg.text,
      quote: span.exact,
      originalText: params.replyText,
      quoteStart: span.start,
      quoteEnd: span.end,
    });

    proposals.push({
      questionId: matchedQuestion?.id ?? null,
      targetClaimId: targetClaim?.id ?? null,
      slotId: targetClaim?.slotId ?? `reply-slot-${proposals.length + 1}`,
      previousValue: targetClaim?.title ?? null,
      proposedValue: seg.text,
      changeType,
      supportingQuote: span.exact,
      quoteStart: span.start,
      quoteEnd: span.end,
      explanation: matchedQuestion
        ? `Addresses open question: "${matchedQuestion.questionText}"`
        : targetClaim
          ? `Proposes ${changeType} for existing claim "${targetClaim.title}"`
          : 'New requirement statement extracted from client reply.',
      validationResult: {
        supported: support.supported,
        reasons: support.reasons,
      },
    });
  }

  return proposals;
}

/**
 * Detects typed (numeric/date) and semantic conflicts between existing claims and incoming text (4.2).
 */
export function detectConflictsAgainstClaims(params: {
  existingClaims: ClaimView[];
  incomingText: string;
}): DetectedConflictDelta[] {
  const conflicts: DetectedConflictDelta[] = [];
  const incomingNums = params.incomingText.match(NUMBER_EXTRACT_RE) ?? [];

  for (const claim of params.existingClaims) {
    if (claim.state === 'Rejected' || claim.state === 'Missing') continue;
    const claimQuote = claim.supportingEvidence[0]?.quote ?? claim.title;

    // 1. Typed numeric/budget contradiction on budget/timeline/quantity claims
    if (claim.category === 'Scope' || claim.category === 'Timeline') {
      const claimNums = claimQuote.match(NUMBER_EXTRACT_RE) ?? [];
      const firstClaimNum = claimNums[0];
      const firstIncomingNum = incomingNums[0];
      if (firstClaimNum && firstIncomingNum) {
        const normA = firstClaimNum.replace(/[^\d.]/g, '');
        const normB = firstIncomingNum.replace(/[^\d.]/g, '');
        if (normA && normB && normA !== normB) {
          conflicts.push({
            slotId: claim.slotId,
            comparisonType: 'typed',
            reason: `Numeric value changed from "${firstClaimNum}" to "${firstIncomingNum}".`,
            claimAId: claim.id,
            claimBId: null,
            evidenceAQuote: claimQuote,
            evidenceBQuote: firstIncomingNum,
          });
        }
      }
    }

    // 2. Semantic negation contradiction (existing Confirmed claim explicitly negated in incoming text)
    if (claim.state === 'Confirmed' && claim.supportingEvidence[0]?.quote) {
      const keyTerm = claim.supportingEvidence[0].quote.split(/\s+/).slice(0, 2).join(' ');
      const negRe = new RegExp(`\\b(?:no|not|skip|drop|without|don['\u2019]t\\s+(?:need|want))\\b[^.!?;\\n]{0,25}${keyTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
      const m = negRe.exec(params.incomingText);
      if (m) {
        conflicts.push({
          slotId: claim.slotId,
          comparisonType: 'semantic',
          reason: `Incoming message contradicts confirmed requirement "${claim.title}".`,
          claimAId: claim.id,
          claimBId: null,
          evidenceAQuote: claim.supportingEvidence[0].quote,
          evidenceBQuote: m[0],
        });
      }
    }
  }

  return conflicts;
}

export function applyProposalStatusRule(
  proposal: ReplyChangeProposal,
  decision: 'ACCEPTED' | 'REJECTED' | 'NEEDS_CLARIFICATION'
): ReplyChangeProposal['status'] {
  if (proposal.status !== 'PENDING_REVIEW' && proposal.status !== 'NEEDS_CLARIFICATION') {
    throw new Error(`Proposal ${proposal.id} already decided (${proposal.status}).`);
  }
  return decision;
}
