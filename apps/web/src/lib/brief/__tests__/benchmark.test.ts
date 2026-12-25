import { evaluateBenchmarkCase } from '@briefready/evaluation';
import { RequirementItem } from '@briefready/contracts';

function item(
  status: RequirementItem['status'],
  quote: string | undefined,
  title: string,
  category: RequirementItem['category']
): RequirementItem {
  return { id: `${status}-${title}`, title, status, category, quote };
}

describe('benchmark scoring', () => {
  test('matches confirmed and unclear by case-insensitive exact quote, one-to-one', () => {
    const benchmarkCase = {
      id: 'score-test',
      split: 'tuning' as const,
      templateHint: 'auto' as const,
      text: 'We need Stripe and a modern look.',
      expected: {
        confirmed: ['Stripe'],
        unclear: ['modern'],
        missing: [],
      },
    };
    const result = evaluateBenchmarkCase(benchmarkCase, [
      item('confirmed', 'STRIPE', 'Payment', 'Payments'),
      item('unclear', 'modern ', 'Modern style', 'Design'),
      item('confirmed', 'Stripe', 'Duplicate unsupported result', 'Payments'),
    ]);

    expect(result.buckets.confirmed.truePositives).toBe(1);
    expect(result.buckets.confirmed.falsePositives).toBe(1);
    expect(result.buckets.confirmed.falseNegatives).toBe(0);
    expect(result.buckets.unclear.truePositives).toBe(1);
    expect(result.inventedConfirmed).toBe(1);
  });

  test('matches missing decisions by category and topic aliases, one-to-one', () => {
    const benchmarkCase = {
      id: 'missing-score-test',
      split: 'holdout' as const,
      templateHint: 'auto' as const,
      text: 'Build a store.',
      expected: { confirmed: [], unclear: [], missing: ['payment', 'delivery'] },
    };
    const result = evaluateBenchmarkCase(benchmarkCase, [
      item('missing', undefined, 'Payment gateway (TBC)', 'Payments'),
      item('missing', undefined, 'Delivery options (TBC)', 'Fulfillment'),
      item('missing', undefined, 'Another payment processor', 'Payments'),
    ]);

    expect(result.buckets.missing.truePositives).toBe(2);
    expect(result.buckets.missing.falsePositives).toBe(1);
  });
});
