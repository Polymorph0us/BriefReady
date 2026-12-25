import { AIGateway, AIProviderAdapter, CircuitBreaker } from '../aiGateway';

const validExtraction = {
  projectTitle: 'Bakery Store',
  clientSummary: 'Summary',
  confirmed: [],
  unclear: [],
  vagueTermVerdicts: [],
  missing: [],
};

describe('3.3 AI Provider Gateway', () => {
  test('falls back to second provider when primary fails and logs selection', async () => {
    const events: string[] = [];
    const primary: AIProviderAdapter = {
      id: 'primary-groq',
      model: 'gpt-oss-20b',
      isConfigured: () => true,
      extract: async () => {
        throw new Error('503 outage');
      },
    };
    const secondary: AIProviderAdapter = {
      id: 'secondary-compat',
      model: 'gpt-4o-mini',
      isConfigured: () => true,
      extract: async () => ({ extraction: validExtraction, tokensUsed: 320 }),
    };

    const gateway = new AIGateway([primary, secondary], (ev) => events.push(ev));
    const res = await gateway.extract({
      rawText: 'Build an online bakery store.',
      vagueTermFilter: 'ecommerce',
    });

    expect(res.provider).toBe('secondary-compat');
    expect(res.fallbackUsed).toBe(true);
    expect(res.tokensUsed).toBe(320);
    expect(events).toEqual(['provider_selected', 'provider_failed', 'provider_selected']);
  });

  test('opens circuit breaker after repeated failures and respects cancellation', async () => {
    const breaker = new CircuitBreaker(2, 60_000);
    expect(breaker.isOpen()).toBe(false);
    breaker.recordFailure();
    breaker.recordFailure();
    expect(breaker.isOpen()).toBe(true);

    const controller = new AbortController();
    controller.abort();
    const adapter: AIProviderAdapter = {
      id: 'primary',
      model: 'm1',
      isConfigured: () => true,
      extract: async () => ({ extraction: validExtraction, tokensUsed: 100 }),
    };
    const gateway = new AIGateway([adapter]);
    const res = await gateway.extract({
      rawText: 'Build an online store.',
      vagueTermFilter: 'auto',
      signal: controller.signal,
    });
    expect(res.provider).toBe('local-rules');
    expect(res.fallbackUsed).toBe(true);
  });
});
