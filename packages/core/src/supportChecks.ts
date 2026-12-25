import { isNegatedSpan } from './vagueTerms';

export type SupportFailureReason =
  | 'date_mismatch'
  | 'number_mismatch'
  | 'negation_mismatch'
  | 'hedging_uncertainty'
  | 'entity_mismatch';

export interface SupportCheckResult {
  supported: boolean;
  reasons: SupportFailureReason[];
}

const YEAR_OR_QUARTER_RE = /\b(?:19|20)\d{2}\b|\bQ[1-4]\b/gi;
const NUMBER_RE = /\b\d[\d,]*(?:\.\d+)?\b/g;
const HEDGE_RE =
  /\b(?:maybe|might|could|possibly|perhaps|not\s+sure|tentative|later|if\s+possible|probably|may\s+(?:add|need|want|include)|considering|thinking\s+about)\b/i;
const KNOWN_ENTITIES = [
  'stripe',
  'paypal',
  'razorpay',
  'shopify',
  'wordpress',
  'webflow',
  'oauth',
  'sso',
  'sap',
  'erp',
  'crm',
  'ios',
  'android',
  'csv',
  'pdf',
  'sourdough',
  'graphql',
  'postgres',
];

function normalizeNum(s: string): string {
  return s.replace(/,/g, '');
}

/**
 * Deterministic evidence support checks (3.4):
 * Verifies dates, numbers, negation, hedging/uncertainty, and named entities.
 * A verbatim quote alone is never sufficient if any support check fails.
 */
export function runSupportChecks(params: {
  claimTitle: string;
  quote: string;
  originalText: string;
  quoteStart: number;
  quoteEnd: number;
}): SupportCheckResult {
  const { claimTitle, quote, originalText, quoteStart, quoteEnd } = params;
  const reasons: SupportFailureReason[] = [];
  const lowerClaim = claimTitle.toLowerCase();
  const lowerQuote = quote.toLowerCase();

  // 1. Date / Year / Quarter mismatch
  const claimDates = (claimTitle.match(YEAR_OR_QUARTER_RE) ?? []).map((d) => d.toLowerCase());
  for (const d of claimDates) {
    if (!lowerQuote.includes(d)) {
      reasons.push('date_mismatch');
      break;
    }
  }

  // 2. Number mismatch
  const claimNums = (claimTitle.match(NUMBER_RE) ?? []).map(normalizeNum);
  const quoteNums = new Set((quote.match(NUMBER_RE) ?? []).map(normalizeNum));
  for (const n of claimNums) {
    if (!quoteNums.has(n)) {
      reasons.push('number_mismatch');
      break;
    }
  }

  // 3. Negation mismatch
  const claimIsNegative = /\b(no|not|exclude|without|never)\b/i.test(claimTitle);
  if (!claimIsNegative && isNegatedSpan(originalText, quoteStart, quoteEnd)) {
    reasons.push('negation_mismatch');
  }

  // 4. Hedging & uncertainty
  const contextStart = Math.max(0, quoteStart - 28);
  const quoteWithPrefix = originalText.slice(contextStart, quoteEnd);
  if (HEDGE_RE.test(quoteWithPrefix)) {
    reasons.push('hedging_uncertainty');
  }

  // 5. Entity mismatch
  for (const entity of KNOWN_ENTITIES) {
    const entityRe = new RegExp(`\\b${entity}\\b`, 'i');
    if (entityRe.test(lowerClaim) && !entityRe.test(lowerQuote)) {
      reasons.push('entity_mismatch');
      break;
    }
  }

  return {
    supported: reasons.length === 0,
    reasons,
  };
}
