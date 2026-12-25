import { Claim, ClaimState, Evidence, Relation, Slot, Source } from '@briefready/contracts';

export interface DeriveSlotStateInput {
  slot: Slot;
  claims: Claim[];
  evidenceById: Map<string, Evidence>;
  sourcesById: Map<string, Source>;
  relations: Relation[];
}

export interface DerivedSlotResult {
  slotId: string;
  state: ClaimState;
  supportingEvidenceIds: string[];
  activeClaimIds: string[];
  ruleId?: string;
  reason: string;
}

export function isVerbatimEvidence(
  evidence: Evidence,
  sourcesById: Map<string, Source>
): boolean {
  const source = sourcesById.get(evidence.sourceId);
  if (!source) return false;
  if (evidence.quoteStart < 0 || evidence.quoteEnd > source.text.length) return false;
  if (evidence.quoteStart >= evidence.quoteEnd) return false;
  return source.text.slice(evidence.quoteStart, evidence.quoteEnd) === evidence.quote;
}

/**
 * Pure deterministic state derivation for a decision slot:
 * Missing | Conflicting | Excluded | Confirmed | Unclear
 */
export function deriveSlotState(input: DeriveSlotStateInput): DerivedSlotResult {
  const { slot, claims, evidenceById, sourcesById, relations } = input;
  const slotClaims = claims.filter((c) => c.slotId === slot.id);

  const supersededIds = new Set(
    relations.filter((r) => r.type === 'supersedes').map((r) => r.toClaimId)
  );
  const activeClaims = slotClaims.filter((c) => !supersededIds.has(c.id));

  if (activeClaims.length === 0) {
    return {
      slotId: slot.id,
      state: 'Missing',
      supportingEvidenceIds: [],
      activeClaimIds: [],
      ruleId: slot.ruleId,
      reason: slot.ruleId
        ? `No claim found for required/applicable slot (rule ${slot.ruleId}).`
        : 'No claim found for slot.',
    };
  }

  const activeIds = new Set(activeClaims.map((c) => c.id));

  // 1. Conflicting: explicit contradicts relation OR >1 distinct normalizedValue on a single-valued slot
  const hasExplicitConflict = relations.some(
    (r) => r.type === 'contradicts' && activeIds.has(r.fromClaimId) && activeIds.has(r.toClaimId)
  );
  const distinctClientValues = new Set(
    activeClaims
      .filter((c) => c.provenance !== 'user_note' && c.normalizedValue)
      .map((c) => c.normalizedValue!.trim().toLowerCase())
  );
  if (hasExplicitConflict || (slot.singleValued && distinctClientValues.size > 1)) {
    return {
      slotId: slot.id,
      state: 'Conflicting',
      supportingEvidenceIds: activeClaims.flatMap((c) => c.evidenceIds),
      activeClaimIds: activeClaims.map((c) => c.id),
      ruleId: slot.ruleId,
      reason: hasExplicitConflict
        ? 'Active claims contradict each other on this slot.'
        : `Multiple conflicting values (${Array.from(distinctClientValues).join(' vs ')}) on single-valued slot.`,
    };
  }

  // 2. Excluded: explicit excludes relation OR all evidence on active claims is negated
  const hasExcludeRelation = relations.some(
    (r) => r.type === 'excludes' && activeIds.has(r.toClaimId)
  );
  const allEvidences = activeClaims.flatMap((c) =>
    c.evidenceIds.map((id) => evidenceById.get(id)).filter((e): e is Evidence => Boolean(e))
  );
  const allNegated =
    allEvidences.length > 0 && allEvidences.every((ev) => ev.isNegated === true);

  if (hasExcludeRelation || allNegated) {
    return {
      slotId: slot.id,
      state: 'Excluded',
      supportingEvidenceIds: allEvidences.map((e) => e.id),
      activeClaimIds: activeClaims.map((c) => c.id),
      ruleId: slot.ruleId,
      reason: 'Requirement was explicitly excluded or negated in the client thread.',
    };
  }

  // 3. Confirmed: non-user_note, non-vague claim with at least one verbatim, non-negated, non-vague evidence
  const verifiedEvidenceIds: string[] = [];
  for (const claim of activeClaims) {
    if (claim.provenance === 'user_note' || claim.vague) continue;
    for (const evId of claim.evidenceIds) {
      const ev = evidenceById.get(evId);
      if (!ev || ev.isNegated || ev.isVague) continue;
      if (isVerbatimEvidence(ev, sourcesById)) {
        verifiedEvidenceIds.push(ev.id);
      }
    }
  }

  if (verifiedEvidenceIds.length > 0) {
    return {
      slotId: slot.id,
      state: 'Confirmed',
      supportingEvidenceIds: verifiedEvidenceIds,
      activeClaimIds: activeClaims.map((c) => c.id),
      ruleId: slot.ruleId,
      reason: 'Supported by verbatim client evidence with no conflicts or exclusions.',
    };
  }

  // 4. Unclear: claim exists but lacks verbatim, non-vague client support
  return {
    slotId: slot.id,
    state: 'Unclear',
    supportingEvidenceIds: [],
    activeClaimIds: activeClaims.map((c) => c.id),
    ruleId: slot.ruleId,
    reason: 'Claim lacks verbatim, unambiguous client evidence.',
  };
}
