import { Claim, Evidence, Relation, Slot, Source } from '@briefready/contracts';
import { deriveSlotState } from '@briefready/core';

describe('Phase 1 pure stateMachine', () => {
  const sourceText =
    'We need Stripe checkout for our online store. Budget is $500, no mobile app please. Make it modern.';
  const source: Source = {
    id: 'src-1',
    provenance: 'request',
    text: sourceText,
  };
  const sourcesById = new Map<string, Source>([[source.id, source]]);

  const makeEvidence = (id: string, quote: string, opts?: Partial<Evidence>): Evidence => {
    const start = sourceText.indexOf(quote);
    return {
      id,
      sourceId: source.id,
      quote,
      quoteStart: start >= 0 ? start : 0,
      quoteEnd: start >= 0 ? start + quote.length : quote.length,
      ...opts,
    };
  };

  test('derives Missing when no active claims exist on a slot', () => {
    const slot: Slot = {
      id: 'slot-delivery',
      name: 'Delivery rules',
      category: 'Fulfillment',
      singleValued: false,
      required: true,
      ruleId: 'CAT-ECOM-DELIVERY',
    };
    const res = deriveSlotState({
      slot,
      claims: [],
      evidenceById: new Map(),
      sourcesById,
      relations: [],
    });
    expect(res.state).toBe('Missing');
    expect(res.ruleId).toBe('CAT-ECOM-DELIVERY');
  });

  test('derives Confirmed only when verbatim non-user_note non-vague evidence exists', () => {
    const slot: Slot = {
      id: 'slot-payment',
      name: 'Payment gateway',
      category: 'Payments',
      singleValued: true,
      required: true,
    };
    const ev = makeEvidence('ev-1', 'Stripe checkout');
    const claim: Claim = {
      id: 'c-1',
      slotId: slot.id,
      title: 'Stripe checkout',
      category: 'Payments',
      normalizedValue: 'stripe',
      provenance: 'request',
      evidenceIds: [ev.id],
    };

    const confirmed = deriveSlotState({
      slot,
      claims: [claim],
      evidenceById: new Map([[ev.id, ev]]),
      sourcesById,
      relations: [],
    });
    expect(confirmed.state).toBe('Confirmed');

    // Property: user_note provenance never yields Confirmed
    const userNoteRes = deriveSlotState({
      slot,
      claims: [{ ...claim, provenance: 'user_note' }],
      evidenceById: new Map([[ev.id, ev]]),
      sourcesById,
      relations: [],
    });
    expect(userNoteRes.state).toBe('Unclear');

    // Property: non-verbatim evidence never yields Confirmed
    const badEv: Evidence = { ...ev, quote: 'PayPal checkout' };
    const nonVerbatimRes = deriveSlotState({
      slot,
      claims: [claim],
      evidenceById: new Map([[badEv.id, badEv]]),
      sourcesById,
      relations: [],
    });
    expect(nonVerbatimRes.state).toBe('Unclear');
  });

  test('derives Excluded when evidence is negated or excluded by relation', () => {
    const slot: Slot = {
      id: 'slot-mobile',
      name: 'Mobile app',
      category: 'Scope',
      singleValued: false,
      required: false,
    };
    const ev = makeEvidence('ev-neg', 'no mobile app', { isNegated: true });
    const claim: Claim = {
      id: 'c-neg',
      slotId: slot.id,
      title: 'Mobile app',
      category: 'Scope',
      provenance: 'request',
      evidenceIds: [ev.id],
    };

    const res = deriveSlotState({
      slot,
      claims: [claim],
      evidenceById: new Map([[ev.id, ev]]),
      sourcesById,
      relations: [],
    });
    expect(res.state).toBe('Excluded');
  });

  test('derives Conflicting on contradicting claims or multiple values on single-valued slot, and respects supersedes', () => {
    const slot: Slot = {
      id: 'slot-budget',
      name: 'Budget',
      category: 'Scope',
      singleValued: true,
      required: true,
    };
    const ev1 = makeEvidence('ev-b1', '$500');
    const ev2: Evidence = {
      id: 'ev-b2',
      sourceId: 'src-2',
      quote: '$2,500',
      quoteStart: 10,
      quoteEnd: 16,
    };
    const src2: Source = {
      id: 'src-2',
      provenance: 'client_reply',
      text: 'Actually, $2,500 works.',
    };
    const allSources = new Map(sourcesById);
    allSources.set(src2.id, src2);

    const c1: Claim = {
      id: 'c-b1',
      slotId: slot.id,
      title: 'Budget $500',
      category: 'Scope',
      normalizedValue: '500',
      provenance: 'request',
      evidenceIds: [ev1.id],
    };
    const c2: Claim = {
      id: 'c-b2',
      slotId: slot.id,
      title: 'Budget $2,500',
      category: 'Scope',
      normalizedValue: '2500',
      provenance: 'client_reply',
      evidenceIds: [ev2.id],
    };

    const conflictRes = deriveSlotState({
      slot,
      claims: [c1, c2],
      evidenceById: new Map([
        [ev1.id, ev1],
        [ev2.id, ev2],
      ]),
      sourcesById: allSources,
      relations: [],
    });
    expect(conflictRes.state).toBe('Conflicting');

    // Superseding c1 resolves conflict to Confirmed
    const rel: Relation = {
      id: 'rel-1',
      type: 'supersedes',
      fromClaimId: c2.id,
      toClaimId: c1.id,
    };
    const resolved = deriveSlotState({
      slot,
      claims: [c1, c2],
      evidenceById: new Map([
        [ev1.id, ev1],
        [ev2.id, ev2],
      ]),
      sourcesById: allSources,
      relations: [rel],
    });
    expect(resolved.state).toBe('Confirmed');

    // Property: claim permutation invariance
    const reversed = deriveSlotState({
      slot,
      claims: [c2, c1],
      evidenceById: new Map([
        [ev2.id, ev2],
        [ev1.id, ev1],
      ]),
      sourcesById: allSources,
      relations: [rel],
    });
    expect(reversed.state).toBe(resolved.state);
  });
});
