import { detectVagueTerms, VAGUE_TERM_RULES } from '../vagueTerms';
import { mergeAndVerifyBrief } from '../mergeAndVerify';
import { SAMPLE_REQUESTS } from '../samples';
import { AnalyzeRequestSchema } from '../schema';

describe('BriefReady analyzer pipeline', () => {
  test('vague-term dictionary covers 100+ subjective buzzwords', () => {
    expect(VAGUE_TERM_RULES.length).toBeGreaterThanOrEqual(100);
  });

  test('detects subjective buzzwords while ignoring false positives like Modern Warfare', () => {
    const text =
      'Not looking for a Modern Warfare style dark theme—keep it modern, sleek, and simple to use ASAP!';
    const matches = detectVagueTerms(text);
    const quotes = matches.map((m) => m.quote.toLowerCase());

    expect(quotes).toContain('modern');
    expect(quotes).toContain('sleek');
    expect(quotes).toContain('simple to use');
    expect(quotes).toContain('asap');
    // "Modern" inside "Modern Warfare" must NOT be flagged
    expect(matches.filter((m) => m.quote.toLowerCase() === 'modern').length).toBe(1);
    const modernWarfareIndex = text.indexOf('Modern Warfare');
    expect(matches.some((m) => m.quoteStart === modernWarfareIndex)).toBe(false);
  });

  test('analyzes the Artisanal Bakery sample with verbatim quotes, unclear terms, and missing TBC items', () => {
    const bakery = SAMPLE_REQUESTS[0];
    const result = mergeAndVerifyBrief({ rawText: bakery.text });

    const confirmed = result.items.filter((i) => i.status === 'confirmed');
    const unclear = result.items.filter((i) => i.status === 'unclear');
    const missing = result.items.filter((i) => i.status === 'missing');

    expect(confirmed.length).toBeGreaterThanOrEqual(3);
    confirmed.forEach((item) => {
      expect(item.quote).toBeTruthy();
      expect(bakery.text.includes(item.quote!)).toBe(true);
    });

    const unclearQuotes = unclear.map((i) => i.quote?.toLowerCase());
    expect(unclearQuotes).toEqual(
      expect.arrayContaining(['modern', 'sleek', 'quickly', 'simple to use', 'asap'])
    );

    const missingTitles = missing.map((i) => i.title.toLowerCase()).join(' ');
    expect(missingTitles).toContain('payment');
    expect(missingTitles).toContain('delivery');

    expect(result.deliverables.length).toBe(confirmed.length);
    expect(result.questions.length).toBeGreaterThanOrEqual(4);
  });

  test('demotes any LLM Confirmed item whose quote is not verbatim in rawText', () => {
    const rawText = 'We want customers to view our menu and order fresh sourdough online.';
    const result = mergeAndVerifyBrief({
      rawText,
      llmExtraction: {
        projectTitle: 'Bakery Site',
        clientSummary: 'Summary',
        confirmed: [
          {
            title: 'Menu display',
            category: 'Feature',
            quote: 'view our menu', // valid verbatim
          },
          {
            title: '500 product catalog with Stripe subscriptions',
            category: 'Feature',
            quote: 'support 500 products and Stripe subscriptions', // hallucinated!
          },
        ],
        unclear: [],
        missing: [],
      },
    });

    const confirmed = result.items.filter((i) => i.status === 'confirmed');
    const demoted = result.items.filter((i) => i.demotedFromConfirmed);

    expect(confirmed).toHaveLength(1);
    expect(confirmed[0].quote).toBe('view our menu');
    expect(demoted).toHaveLength(1);
    expect(demoted[0].status).toBe('unclear');
    expect(result.stats.demotedQuotes).toBe(1);
    // Deliverables strictly exclude demoted/unclear items
    expect(result.deliverables).toHaveLength(1);
  });

  test('enforces rawText length constraints (10..10000 chars)', () => {
    expect(AnalyzeRequestSchema.safeParse({ rawText: 'too short' }).success).toBe(false);
    expect(AnalyzeRequestSchema.safeParse({ rawText: 'a'.repeat(10001) }).success).toBe(false);
    expect(AnalyzeRequestSchema.safeParse({ rawText: 'Build an online store for our bakery.' }).success).toBe(true);
  });

  test('never promotes unparsed vague sentences to Confirmed in local-rules mode', () => {
    const rawText = 'We need a modern, simple invoicing tool built ASAP for our agency.';
    const result = mergeAndVerifyBrief({ rawText });
    const confirmed = result.items.filter((i) => i.status === 'confirmed');
    const unclear = result.items.filter((i) => i.status === 'unclear');

    expect(confirmed).toHaveLength(0);
    expect(unclear.length).toBeGreaterThanOrEqual(3);
  });

  test('extracts multiple matches of the same confirmed pattern', () => {
    const rawText = 'We need a blog and an admin panel with inventory management.';
    const result = mergeAndVerifyBrief({ rawText });
    const confirmedQuotes = result.items
      .filter((i) => i.status === 'confirmed')
      .map((i) => i.quote?.toLowerCase());

    expect(confirmedQuotes).toEqual(
      expect.arrayContaining(['blog', 'admin panel', 'inventory management'])
    );
  });

  test('preserves deterministic missing checks and templateHint in hybrid-llm mode', () => {
    const rawText = 'Customers can view our menu and order fresh sourdough online.';
    const result = mergeAndVerifyBrief({
      rawText,
      templateHint: 'ecommerce',
      llmExtraction: {
        projectTitle: 'Bakery Site',
        clientSummary: 'Summary',
        confirmed: [{ title: 'Menu display', category: 'Feature', quote: 'view our menu' }],
        unclear: [],
        missing: [],
      },
    });

    const missingCategories = result.items
      .filter((i) => i.status === 'missing')
      .map((i) => i.category);
    expect(missingCategories).toEqual(
      expect.arrayContaining(['Payments', 'Fulfillment', 'Timeline'])
    );
  });
});
