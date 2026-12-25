import { runSupportChecks } from '../supportChecks';
import { verifyEntailment } from '../entailmentVerifier';

describe('3.4 Support Checks & 3.5 Entailment Verification', () => {
  test('rejects date, number, negation, hedging, and entity mismatches despite verbatim quote', () => {
    // Date mismatch: source 2025 vs claim 2026
    const dateText = 'Launch target is Q2 2025 for our storefront.';
    const dateRes = runSupportChecks({
      claimTitle: 'Launch in 2026',
      quote: 'Q2 2025',
      originalText: dateText,
      quoteStart: dateText.indexOf('Q2 2025'),
      quoteEnd: dateText.indexOf('Q2 2025') + 7,
    });
    expect(dateRes.supported).toBe(false);
    expect(dateRes.reasons).toContain('date_mismatch');

    // Number mismatch: source 50 vs claim 500
    const numText = 'Support 50 products in catalog.';
    const numRes = runSupportChecks({
      claimTitle: '500 product catalog',
      quote: '50 products',
      originalText: numText,
      quoteStart: numText.indexOf('50 products'),
      quoteEnd: numText.indexOf('50 products') + 11,
    });
    expect(numRes.supported).toBe(false);
    expect(numRes.reasons).toContain('number_mismatch');

    // Negation mismatch
    const negText = 'We do not want Stripe checkout.';
    const negRes = runSupportChecks({
      claimTitle: 'Stripe checkout',
      quote: 'Stripe checkout',
      originalText: negText,
      quoteStart: negText.indexOf('Stripe checkout'),
      quoteEnd: negText.indexOf('Stripe checkout') + 15,
    });
    expect(negRes.supported).toBe(false);
    expect(negRes.reasons).toContain('negation_mismatch');

    // Hedging / uncertainty
    const hedgeText = 'We might add a blog later if possible.';
    const hedgeRes = runSupportChecks({
      claimTitle: 'Blog section',
      quote: 'add a blog later',
      originalText: hedgeText,
      quoteStart: hedgeText.indexOf('add a blog later'),
      quoteEnd: hedgeText.indexOf('add a blog later') + 16,
    });
    expect(hedgeRes.supported).toBe(false);
    expect(hedgeRes.reasons).toContain('hedging_uncertainty');

    // Entity mismatch
    const entText = 'Customers need online payments.';
    const entRes = runSupportChecks({
      claimTitle: 'Razorpay checkout',
      quote: 'online payments',
      originalText: entText,
      quoteStart: entText.indexOf('online payments'),
      quoteEnd: entText.indexOf('online payments') + 15,
    });
    expect(entRes.supported).toBe(false);
    expect(entRes.reasons).toContain('entity_mismatch');
  });

  test('entailment verifier detects semantic leaps and fails closed on verifier errors', async () => {
    const leap = await verifyEntailment({
      claimTitle: 'Enterprise SSO with SAML audit logging',
      quote: 'user login',
      category: 'Technical',
    });
    expect(leap.risky).toBe(true);
    expect(leap.verified).toBe(false);

    const errRes = await verifyEntailment({
      claimTitle: 'Stripe subscription billing',
      quote: 'Stripe',
      category: 'Payments',
      externalVerifier: async () => {
        throw new Error('verifier timeout');
      },
    });
    expect(errRes.risky).toBe(true);
    expect(errRes.verified).toBe(false);
  });
});
