import { RequirementCategory } from '@briefready/contracts';

export interface EntailmentResult {
  risky: boolean;
  verified: boolean;
  reason: string;
}

const STOP_WORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'for',
  'to',
  'of',
  'in',
  'on',
  'with',
  'by',
  'is',
  'are',
  'be',
  'support',
  'capability',
  'feature',
  'system',
  'integration',
]);

function contentTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
}

/**
 * Classifies whether a claim is risky (semantic leap or high-impact category
 * where claim introduces concepts not explicitly grounded in the quote).
 */
export function isRiskyClaim(params: {
  claimTitle: string;
  quote: string;
  category: RequirementCategory;
}): boolean {
  const claimTokens = contentTokens(params.claimTitle);
  const quoteLower = params.quote.toLowerCase();
  const ungrounded = claimTokens.filter((t) => !quoteLower.includes(t));
  if (ungrounded.length >= 2) return true;
  return (
    ungrounded.length >= 1 &&
    (params.category === 'Payments' ||
      params.category === 'Technical' ||
      params.category === 'Scope')
  );
}

export type ExternalEntailmentFn = (params: {
  claimTitle: string;
  quote: string;
}) => Promise<{ entailed: boolean; reason?: string }>;

/**
 * Second-layer entailment verification (3.5) for risky claims.
 * Fail-closed: any verifier error, timeout, or unavailable result returns `verified: false`.
 */
export async function verifyEntailment(params: {
  claimTitle: string;
  quote: string;
  category: RequirementCategory;
  externalVerifier?: ExternalEntailmentFn;
}): Promise<EntailmentResult> {
  const risky = isRiskyClaim(params);
  if (!risky) {
    return { risky: false, verified: true, reason: 'Directly grounded in verbatim quote.' };
  }

  const claimTokens = contentTokens(params.claimTitle);
  const quoteLower = params.quote.toLowerCase();
  const ungrounded = claimTokens.filter((t) => !quoteLower.includes(t));

  if (params.externalVerifier) {
    try {
      const res = await params.externalVerifier({
        claimTitle: params.claimTitle,
        quote: params.quote,
      });
      if (!res.entailed) {
        return {
          risky: true,
          verified: false,
          reason: res.reason ?? 'Entailment verifier rejected semantic leap.',
        };
      }
      return { risky: true, verified: true, reason: res.reason ?? 'Entailed by external verifier.' };
    } catch {
      return {
        risky: true,
        verified: false,
        reason: 'Entailment verifier failed or unavailable (fail-closed).',
      };
    }
  }

  // Deterministic fail-closed check when no external verifier is configured
  if (ungrounded.length >= 2) {
    return {
      risky: true,
      verified: false,
      reason: `Potential semantic leap: ungrounded terms (${ungrounded.join(', ')}) not in quote.`,
    };
  }

  return { risky: true, verified: true, reason: 'Grounded within single-concept tolerance.' };
}
