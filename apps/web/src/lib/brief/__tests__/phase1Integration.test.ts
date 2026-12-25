import {
  Claim,
  ClaimSchema,
  Evidence,
  EvidenceSchema,
  LabelledCaseSchema,
  Relation,
  RelationSchema,
  Slot,
  SlotSchema,
  Source,
  SourceSchema,
} from '@briefready/contracts';
import { deriveSlotState } from '@briefready/core';
import { evaluateDecisionCatalogue } from '@briefready/core';
import { evaluateTypedConflicts } from '@briefready/core';
import { mergeAndVerifyBrief } from '@briefready/core';
import { adaptBriefToPhase1 } from '@briefready/evaluation';

describe('Gate 1 End-to-End Thread Demo', () => {
  test('explains Confirmed, Unclear, Conflicting, Excluded, and Missing states on one thread', () => {
    const rawText =
      'We need an online store with Stripe checkout and a modern look. No mobile app. We also need a multi-vendor marketplace with real-time sync for $500 in 3 days.';

    const source: Source = SourceSchema.parse({
      id: 'src-demo',
      provenance: 'request',
      text: rawText,
    });
    const sourcesById = new Map<string, Source>([[source.id, source]]);

    // 1. Confirmed slot (verbatim quote)
    const paymentSlot: Slot = SlotSchema.parse({
      id: 'slot-payment',
      name: 'Payment gateway',
      category: 'Payments',
      singleValued: true,
      required: true,
    });
    const evPayment: Evidence = EvidenceSchema.parse({
      id: 'ev-pay',
      sourceId: source.id,
      quote: 'Stripe checkout',
      quoteStart: rawText.indexOf('Stripe checkout'),
      quoteEnd: rawText.indexOf('Stripe checkout') + 'Stripe checkout'.length,
    });
    const claimPayment: Claim = ClaimSchema.parse({
      id: 'c-pay',
      slotId: paymentSlot.id,
      title: 'Stripe checkout',
      category: 'Payments',
      normalizedValue: 'stripe',
      provenance: 'request',
      evidenceIds: [evPayment.id],
    });
    const paymentResult = deriveSlotState({
      slot: paymentSlot,
      claims: [claimPayment],
      evidenceById: new Map([[evPayment.id, evPayment]]),
      sourcesById,
      relations: [],
    });
    expect(paymentResult.state).toBe('Confirmed');

    // 2. Unclear slot (subjective buzzword)
    const designSlot: Slot = SlotSchema.parse({
      id: 'slot-design',
      name: 'Visual design',
      category: 'Design',
      singleValued: false,
      required: false,
    });
    const evModern: Evidence = EvidenceSchema.parse({
      id: 'ev-mod',
      sourceId: source.id,
      quote: 'modern',
      quoteStart: rawText.indexOf('modern'),
      quoteEnd: rawText.indexOf('modern') + 'modern'.length,
      isVague: true,
    });
    const claimModern: Claim = ClaimSchema.parse({
      id: 'c-mod',
      slotId: designSlot.id,
      title: 'Modern look',
      category: 'Design',
      provenance: 'request',
      evidenceIds: [evModern.id],
      vague: true,
    });
    const designResult = deriveSlotState({
      slot: designSlot,
      claims: [claimModern],
      evidenceById: new Map([[evModern.id, evModern]]),
      sourcesById,
      relations: [],
    });
    expect(designResult.state).toBe('Unclear');

    // 3. Excluded slot (explicit negation)
    const mobileSlot: Slot = SlotSchema.parse({
      id: 'slot-mobile',
      name: 'Mobile app',
      category: 'Scope',
      singleValued: false,
      required: false,
    });
    const evMobile: Evidence = EvidenceSchema.parse({
      id: 'ev-mob',
      sourceId: source.id,
      quote: 'No mobile app',
      quoteStart: rawText.indexOf('No mobile app'),
      quoteEnd: rawText.indexOf('No mobile app') + 'No mobile app'.length,
      isNegated: true,
    });
    const claimMobile: Claim = ClaimSchema.parse({
      id: 'c-mob',
      slotId: mobileSlot.id,
      title: 'Mobile app',
      category: 'Scope',
      provenance: 'request',
      evidenceIds: [evMobile.id],
    });
    const relExclude: Relation = RelationSchema.parse({
      id: 'rel-ex',
      type: 'excludes',
      fromClaimId: claimMobile.id,
      toClaimId: claimMobile.id,
    });
    const mobileResult = deriveSlotState({
      slot: mobileSlot,
      claims: [claimMobile],
      evidenceById: new Map([[evMobile.id, evMobile]]),
      sourcesById,
      relations: [relExclude],
    });
    expect(mobileResult.state).toBe('Excluded');

    // 4. Conflicting slots (typed budget & timeline conflicts)
    const conflicts = evaluateTypedConflicts({ source, confirmedCount: 4 });
    expect(conflicts.derived.map((d) => d.state)).toEqual(['Conflicting', 'Conflicting']);

    // 5. Missing slot from Decision Catalogue (named rule)
    const missing = evaluateDecisionCatalogue(rawText, 'ecommerce');
    const deliveryMissing = missing.find((m) => m.slot.id === 'slot-delivery');
    expect(deliveryMissing).toBeDefined();
    expect(deliveryMissing?.ruleId).toBe('RULE-ECOM-DELIVERY');
    const deliveryResult = deriveSlotState({
      slot: deliveryMissing!.slot,
      claims: [],
      evidenceById: new Map(),
      sourcesById,
      relations: [],
    });
    expect(deliveryResult.state).toBe('Missing');

    // 6. Passes through BriefReady analyzer + evalAdapter + LabelledCaseSchema
    const brief = mergeAndVerifyBrief({ rawText, templateHint: 'ecommerce' });
    const adapted = adaptBriefToPhase1(brief, source, 'ecommerce');
    expect(adapted.unsupportedConfirmedCount).toBe(0);
    expect(adapted.predictions.some((p) => p.state === 'Confirmed')).toBe(true);
    expect(adapted.predictions.some((p) => p.state === 'Conflicting')).toBe(true);
    expect(adapted.predictions.some((p) => p.state === 'Missing' && p.ruleId === 'RULE-ECOM-DELIVERY')).toBe(true);

    const validatedCase = LabelledCaseSchema.parse({
      id: 'demo-thread-1',
      split: 'tuning',
      templateHint: 'ecommerce',
      sources: [source],
      expected: [
        { slotId: 'slot-payment', state: 'Confirmed', quote: 'Stripe checkout' },
        { slotId: 'slot-delivery', state: 'Missing', ruleId: 'RULE-ECOM-DELIVERY' },
      ],
    });
    expect(validatedCase.id).toBe('demo-thread-1');
  });
});
