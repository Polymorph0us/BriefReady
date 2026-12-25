import { evaluateDecisionCatalogue } from '@briefready/core';
import { evaluateTypedConflicts } from '@briefready/core';

describe('Phase 1 Decision Catalogue & Typed Conflicts', () => {
  test('every Missing catalogue result names its ruleId and slot.id and respects industry filter', () => {
    const rawText = 'We need an online store for fresh bread with local delivery.';
    const missing = evaluateDecisionCatalogue(rawText, 'ecommerce');

    expect(missing.length).toBeGreaterThan(0);
    for (const item of missing) {
      expect(item.ruleId).toMatch(/^RULE-/);
      expect(item.slot.id).toMatch(/^slot-/);
    }
    expect(missing.map((m) => m.ruleId)).toEqual(
      expect.arrayContaining(['RULE-ECOM-PAYMENT', 'RULE-ECOM-DELIVERY', 'RULE-WEB-BUDGET'])
    );
  });

  test('typedConflicts reuses existing budget/timeline parsers and yields Conflicting state', () => {
    const result = evaluateTypedConflicts({
      source: {
        id: 'src-1',
        provenance: 'request',
        text: 'We need a multi-vendor marketplace with mobile app and real-time sync for $500 in 3 days.',
      },
      confirmedCount: 4,
    });

    expect(result.derived).toHaveLength(2);
    expect(result.derived.every((d) => d.state === 'Conflicting')).toBe(true);
    expect(result.derived.map((d) => d.ruleId)).toEqual([
      'CONFLICT-BUDGET-SCOPE',
      'CONFLICT-TIMELINE-SCOPE',
    ]);
  });
});
