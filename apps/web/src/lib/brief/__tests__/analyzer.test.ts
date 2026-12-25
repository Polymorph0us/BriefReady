import { detectVagueTerms, VAGUE_TERM_RULES } from '@briefready/core';
import { mergeAndVerifyBrief } from '@briefready/core';
import { SAMPLE_REQUESTS } from '@briefready/core';
import { AnalyzeRequestSchema } from '@briefready/contracts';
import { extractMissingByRules } from '@briefready/core';
import { formatBriefAsMarkdown, formatClientQuestionnaire } from '@briefready/core';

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

  test('rejects any LLM Confirmed item whose quote is not verbatim in rawText and logs count without text', () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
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
        vagueTermVerdicts: [],
        missing: [],
      },
    });

    const confirmed = result.items.filter((i) => i.status === 'confirmed');
    const fabricated = result.items.filter((i) =>
      i.title.includes('500 product catalog')
    );

    expect(confirmed).toHaveLength(1);
    expect(confirmed[0].quote).toBe('view our menu');
    expect(confirmed[0].provenance).toBe('request');
    expect(fabricated).toHaveLength(0);
    expect(result.stats.rejectedQuotes).toBe(1);
    expect(result.deliverables).toHaveLength(1);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Rejected 1 fabricated quote(s)'));
    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('Stripe subscriptions'));
    warnSpy.mockRestore();
  });

  test('reserves critical priority for missing questions supported by nearby client context', () => {
    const extraction = {
      projectTitle: 'Law Firm Website',
      clientSummary: 'Informational redesign.',
      confirmed: [],
      unclear: [],
      vagueTermVerdicts: [],
      missing: [
        {
          title: 'Payment gateway',
          category: 'Payments' as const,
          reason: 'Payment details are unknown.',
          question: 'Which payment gateway is needed?',
          priority: 'high' as const,
        },
      ],
    };
    const ordinary = mergeAndVerifyBrief({
      rawText: 'Please redesign our law firm informational website.',
      llmExtraction: extraction,
    });
    expect(ordinary.questions.find((question) => question.question.includes('payment'))?.priority).toBe('medium');

    const critical = mergeAndVerifyBrief({
      rawText: 'Payment gateway is critical to launch; the site cannot accept orders without it.',
      llmExtraction: extraction,
    });
    expect(critical.questions.find((question) => question.question.includes('payment'))?.priority).toBe('high');
  });

  test('does not add payment or photography checks from project type alone', () => {
    const informationalSite = extractMissingByRules(
      'Build an informational website for our law firm.',
      'ecommerce'
    );
    expect(informationalSite.map((item) => item.id)).not.toContain('missing-payment');
    expect(informationalSite.map((item) => item.id)).not.toContain('missing-content');

    const onlineStore = extractMissingByRules(
      'Build a product catalog and online checkout for our bakery; we need product photography.',
      'ecommerce'
    );
    expect(onlineStore.map((item) => item.id)).toContain('missing-payment');
    expect(onlineStore.map((item) => item.id)).toContain('missing-content');
  });

  test('enforces rawText length constraints (10..10000 chars)', () => {
    expect(AnalyzeRequestSchema.safeParse({ rawText: 'too short' }).success).toBe(false);
    expect(AnalyzeRequestSchema.safeParse({ rawText: 'a'.repeat(10001) }).success).toBe(false);
    expect(AnalyzeRequestSchema.safeParse({ rawText: 'Build an online store for our bakery.' }).success).toBe(true);
  });

  test('accepts industry template filters on analysis requests', () => {
    expect(
      AnalyzeRequestSchema.safeParse({
        rawText: 'Build an online store for our bakery.',
        templateHint: 'ecommerce',
      }).success
    ).toBe(true);
  });

  test('never promotes unparsed vague sentences to Confirmed in local-rules mode', () => {
    const rawText = 'We need a modern, simple custom solution built ASAP for our agency.';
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
        vagueTermVerdicts: [],
        missing: [],
      },
    });

    const missingCategories = result.items
      .filter((i) => i.status === 'missing')
      .map((i) => i.category);
    expect(missingCategories).toEqual(
      expect.arrayContaining(['Payments', 'Timeline'])
    );
    expect(missingCategories).not.toContain('Fulfillment');
  });

  test('ignores negated vague terms and negated confirmed patterns', () => {
    const rawText =
      'We do not want a modern theme, and this is not an e-commerce website. We need Stripe and CSV export.';
    const result = mergeAndVerifyBrief({ rawText });

    const confirmedQuotes = result.items
      .filter((i) => i.status === 'confirmed')
      .map((i) => i.quote?.toLowerCase());
    const unclearQuotes = result.items
      .filter((i) => i.status === 'unclear')
      .map((i) => i.quote?.toLowerCase());

    expect(unclearQuotes).not.toContain('modern');
    expect(confirmedQuotes).not.toContain('e-commerce website');
    expect(confirmedQuotes).toEqual(expect.arrayContaining(['stripe', 'csv export']));
  });

  test('drops only high-confidence false-positive verdicts at the matching occurrence', () => {
    const rawText = 'A modern joke; another modern phrase; build a modern storefront.';
    const starts = [
      rawText.indexOf('modern'),
      rawText.indexOf('modern', rawText.indexOf('modern') + 1),
      rawText.lastIndexOf('modern'),
    ];
    const result = mergeAndVerifyBrief({
      rawText,
      llmExtraction: {
        projectTitle: 'Storefront',
        clientSummary: 'Summary',
        confirmed: [],
        unclear: starts.map((quoteStart, index) => ({
          title: `Modern occurrence ${index + 1}`,
          category: 'Design' as const,
          quote: 'modern',
          quoteStart,
          quoteEnd: quoteStart + 'modern'.length,
          reason: 'Needs definition.',
          question: 'What style do you mean?',
          confidence: 0.8,
          priority: 'medium' as const,
        })),
        vagueTermVerdicts: starts.map((quoteStart, index) => ({
          term: 'modern',
          quoteStart,
          quoteEnd: quoteStart + 'modern'.length,
          isFalsePositive: index < 2,
          confidence: index === 0 ? 0.8 : 0.79,
        })),
        missing: [],
      },
    });

    const unclear = result.items.filter((item) => item.status === 'unclear' && item.quote === 'modern');
    expect(unclear.map((item) => item.quoteStart)).toEqual([starts[1], starts[2]]);
    expect(result.stats.buzzwordsCaught).toBe(2);
  });

  test('keeps all regex matches in local-rules mode without LLM verdicts', () => {
    const result = mergeAndVerifyBrief({
      rawText: 'A modern joke; build a modern storefront.',
    });
    expect(result.items.filter((item) => item.status === 'unclear' && item.quote === 'modern')).toHaveLength(2);
  });

  test('does not confirm terms negated before or after them in local and LLM modes', () => {
    const rawText = 'Stripe is not needed. We do not need PayPal. Razorpay is required.';
    const local = mergeAndVerifyBrief({ rawText });
    expect(
      local.items
        .filter((item) => item.status === 'confirmed')
        .map((item) => item.quote?.toLowerCase())
    ).toContain('razorpay');
    expect(
      local.items
        .filter((item) => item.status === 'confirmed')
        .map((item) => item.quote?.toLowerCase())
    ).not.toEqual(expect.arrayContaining(['stripe', 'paypal']));

    const hybrid = mergeAndVerifyBrief({
      rawText,
      llmExtraction: {
        projectTitle: 'Payments',
        clientSummary: 'Summary',
        confirmed: [
          { title: 'Stripe', category: 'Payments', quote: 'Stripe is not needed' },
          { title: 'PayPal', category: 'Payments', quote: 'PayPal' },
          { title: 'Razorpay', category: 'Payments', quote: 'Razorpay' },
        ],
        unclear: [],
        vagueTermVerdicts: [],
        missing: [],
      },
    });
    const hybridQuotes = hybrid.items
      .filter((item) => item.status === 'confirmed')
      .map((item) => item.quote?.toLowerCase());
    expect(hybridQuotes).toContain('razorpay');
    expect(hybridQuotes).not.toEqual(expect.arrayContaining(['stripe', 'paypal']));
  });

  test('ignores vague terms negated on either side of the term', () => {
    const rawText = 'We do not want a modern theme. The modern style is not needed.';
    const result = mergeAndVerifyBrief({ rawText });
    expect(
      result.items.filter((item) => item.status === 'unclear' && item.quote === 'modern')
    ).toHaveLength(0);
  });

  test('does not treat modal may as a launch month but recognizes May with date context', () => {
    const modalMay = mergeAndVerifyBrief({
      rawText: 'We may add a booking portal next quarter.',
      templateHint: 'marketing',
    });
    expect(
      modalMay.items.some((item) => item.status === 'missing' && item.category === 'Timeline')
    ).toBe(true);

    const calendarMay = mergeAndVerifyBrief({
      rawText: 'Please target the website launch in May 2027.',
      templateHint: 'marketing',
    });
    expect(
      calendarMay.items.some((item) => item.status === 'missing' && item.category === 'Timeline')
    ).toBe(false);
  });

  test('recognizes INR budget formats and checks them against the named scope threshold', () => {
    const budgetMentions = ['₹40,000', 'Rs 40,000', 'INR 1,00,000'];
    for (const budget of budgetMentions) {
      const rawText = `We need a multi-vendor marketplace with a mobile app and real-time sync for ${budget}.`;
      const result = mergeAndVerifyBrief({ rawText, templateHint: 'ecommerce' });
      expect(
        result.items.some((item) => item.status === 'missing' && item.title.toLowerCase().includes('budget'))
      ).toBe(false);
      const conflict = result.items.find((item) => item.id === 'conflict-budget-scope');
      expect(conflict?.quote).toBe(budget);
      expect(rawText.slice(conflict?.quoteStart, conflict?.quoteEnd)).toBe(budget);
    }

    const aboveThreshold = mergeAndVerifyBrief({
      rawText: 'We need a multi-vendor marketplace with a mobile app and real-time sync for INR 1,00,001.',
    });
    expect(aboveThreshold.items.some((item) => item.id === 'conflict-budget-scope')).toBe(false);
  });

  test('extracts concrete verb-object clauses and infers domain project title', () => {
    const rawText =
      'Build a tool for our dental clinic to allow users to export monthly invoices.';
    const result = mergeAndVerifyBrief({ rawText });

    expect(result.projectTitle).toBe('Dental Clinic Project Brief');
    expect(
      result.items.some(
        (i) => i.status === 'confirmed' && i.quote?.includes('allow users to export monthly invoices')
      )
    ).toBe(true);
  });

  test('flags budget and timeline feasibility conflicts on complex scope', () => {
    const rawText =
      'We need a multi-vendor marketplace with a mobile app and real-time sync for $500 in 3 days.';
    const result = mergeAndVerifyBrief({ rawText });

    const conflictIds = result.items.map((i) => i.id);
    expect(conflictIds).toEqual(
      expect.arrayContaining(['conflict-budget-scope', 'conflict-timeline-scope'])
    );
  });

  test('applies SaaS word filtering and smart-quote normalization in verbatim verification', () => {
    const rawText = "We need a scalable site where customers can view the team's menu.";
    const result = mergeAndVerifyBrief({
      rawText,
      templateHint: 'saas',
      llmExtraction: {
        projectTitle: 'Menu Site',
        clientSummary: 'Summary',
        confirmed: [
          {
            title: 'Team menu',
            category: 'Feature',
            quote: 'view the team’s menu', // curly apostrophe normalized back to rawText
          },
        ],
        unclear: [],
        vagueTermVerdicts: [],
        missing: [],
      },
    });

    expect(result.items.some((i) => i.status === 'confirmed')).toBe(true);
    expect(
      result.items.some(
        (i) => i.status === 'unclear' && i.quote?.toLowerCase() === 'scalable'
      )
    ).toBe(true);
  });

  test('filters industry-specific vague words by selected project type', () => {
    const text = 'We need a scalable, high-converting platform with frictionless checkout.';
    const autoTerms = detectVagueTerms(text, 'auto').map((item) => item.term);
    const saasTerms = detectVagueTerms(text, 'saas').map((item) => item.term);
    const marketingTerms = detectVagueTerms(text, 'marketing').map((item) => item.term);
    const ecommerceTerms = detectVagueTerms(text, 'ecommerce').map((item) => item.term);

    expect(autoTerms).toEqual(expect.arrayContaining(['scalable', 'high-converting', 'frictionless checkout']));
    expect(saasTerms).toContain('scalable');
    expect(saasTerms).not.toContain('frictionless checkout');
    expect(marketingTerms).toContain('high-converting');
    expect(ecommerceTerms).toEqual(expect.arrayContaining(['high-converting', 'frictionless checkout']));
  });

  test('ignores vague terms and features negated with curly apostrophes', () => {
    const rawText = 'We don\u2019t want a modern look, and Stripe isn\u2019t needed for our online store.';
    const result = mergeAndVerifyBrief({ rawText });

    const quotes = result.items.map((i) => i.quote?.toLowerCase()).filter(Boolean);
    expect(quotes).not.toContain('modern');
    expect(quotes).not.toContain('stripe');
    expect(quotes).toContain('online store');
  });

  test('exports brief as markdown and client questionnaire cleanly', () => {
    const result = mergeAndVerifyBrief({
      rawText: 'We need an online store for our bakery with fresh sourdough.',
    });

    const md = formatBriefAsMarkdown(result);
    const questionnaire = formatClientQuestionnaire(result);

    expect(md).toContain(`# ${result.projectTitle}`);
    expect(md).toContain('## 1. Confirmed Scope (Verbatim Verified)');
    expect(md).toContain('### Original Client Request');
    expect(questionnaire).toContain(result.projectTitle);
    expect(questionnaire).toContain('1.');
  });
});
