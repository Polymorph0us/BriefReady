import { mapRedactedSpanToOriginal, redactSensitiveText } from '../redaction';

describe('3.8 Sensitive Information Redaction & Offset Mapping', () => {
  test('masks emails, phones, and secrets while mapping downstream quotes back to original offsets', () => {
    const original =
      'Contact alice@bakery.com or 415-555-0199 (key gsk_1234567890abcdef). We need Stripe checkout for $500.';
    const { redactedText, entries } = redactSensitiveText(original);

    expect(redactedText).not.toContain('alice@bakery.com');
    expect(redactedText).not.toContain('415-555-0199');
    expect(redactedText).not.toContain('gsk_1234567890abcdef');
    expect(redactedText).toContain('[REDACTED_EMAIL_1]');
    expect(redactedText).toContain('[REDACTED_PHONE_1]');
    expect(redactedText).toContain('[REDACTED_SECRET_1]');
    // Preserves prices cleanly
    expect(redactedText).toContain('$500');

    const quote = 'Stripe checkout';
    const redStart = redactedText.indexOf(quote);
    const redEnd = redStart + quote.length;
    const mapped = mapRedactedSpanToOriginal(redStart, redEnd, entries);

    expect(original.slice(mapped.start, mapped.end)).toBe(quote);
  });
});
