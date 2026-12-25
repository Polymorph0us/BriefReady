import { LLMExtraction, LLMExtractionSchema, VagueTermFilter } from '@briefready/contracts';
import { detectVagueTerms } from './vagueTerms';
import { consumeDailyTokenBudget, estimateRequestTokens } from './rateLimit';

export interface GatewayExtractRequest {
  rawText: string;
  vagueTermFilter: VagueTermFilter;
  signal?: AbortSignal;
  deadlineMs?: number;
  maxCompletionTokens?: number;
}

export interface GatewayExtractResponse {
  extraction: LLMExtraction | null;
  provider: string;
  model: string | null;
  tokensUsed: number;
  fallbackUsed: boolean;
  warnings: string[];
}

export interface AIProviderAdapter {
  readonly id: string;
  readonly model: string;
  isConfigured(): boolean;
  extract(req: GatewayExtractRequest & { timeoutMs: number }): Promise<{
    extraction: LLMExtraction;
    tokensUsed: number;
  }>;
}

export class CircuitBreaker {
  private failures = 0;
  private openedAt: number | null = null;

  constructor(
    private readonly failureThreshold = 3,
    private readonly resetTimeoutMs = 30_000
  ) {}

  isOpen(now = Date.now()): boolean {
    if (this.openedAt === null) return false;
    if (now - this.openedAt >= this.resetTimeoutMs) {
      // Half-open: allow one probe
      return false;
    }
    return true;
  }

  recordSuccess(): void {
    this.failures = 0;
    this.openedAt = null;
  }

  recordFailure(now = Date.now()): void {
    this.failures += 1;
    if (this.failures >= this.failureThreshold) {
      this.openedAt = now;
    }
  }
}

function createOpenAICompatibleAdapter(config: {
  id: string;
  apiKeyEnv: string;
  baseUrlEnv: string;
  defaultBaseUrl: string;
  modelEnv: string;
  defaultModel: string;
}): AIProviderAdapter {
  return {
    id: config.id,
    get model() {
      return process.env[config.modelEnv] || config.defaultModel;
    },
    isConfigured() {
      return Boolean(process.env[config.apiKeyEnv]);
    },
    async extract(req) {
      const apiKey = process.env[config.apiKeyEnv];
      if (!apiKey) throw new Error(`${config.id} API key not configured`);

      const baseUrl = (process.env[config.baseUrlEnv] || config.defaultBaseUrl).replace(/\/+$/, '');
      const model = process.env[config.modelEnv] || config.defaultModel;
      const candidates = detectVagueTerms(req.rawText, req.vagueTermFilter).map(
        ({ term, quote, quoteStart, quoteEnd }) => ({ term, quote, quoteStart, quoteEnd })
      );

      const controller = new AbortController();
      const onExternalAbort = () => controller.abort();
      req.signal?.addEventListener('abort', onExternalAbort, { once: true });
      const timer = setTimeout(() => controller.abort(), req.timeoutMs);

      try {
        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          signal: controller.signal,
          body: JSON.stringify({
            model,
            temperature: 0.1,
            max_completion_tokens: req.maxCompletionTokens ?? 4096,
            response_format: { type: 'json_object' },
            messages: [
              {
                role: 'system',
                content:
                  'Extract confirmed (verbatim quotes only), unclear, vagueTermVerdicts, and missing items as JSON.',
              },
              {
                role: 'user',
                content: `<client_request>\n${req.rawText}\n</client_request>\nCandidates:\n${JSON.stringify(candidates)}`,
              },
            ],
          }),
        });

        if (!res.ok) {
          throw new Error(`${config.id} returned HTTP ${res.status}`);
        }
        const data = (await res.json()) as {
          usage?: { total_tokens?: number };
          choices?: Array<{ finish_reason?: string; message?: { content?: string } }>;
        };
        if (data.choices?.[0]?.finish_reason === 'length') {
          throw new Error(`${config.id} response truncated at token limit`);
        }
        const content = data.choices?.[0]?.message?.content;
        if (!content) {
          throw new Error(`${config.id} returned empty response`);
        }
        const parsed = LLMExtractionSchema.safeParse(JSON.parse(content));
        if (!parsed.success) {
          throw new Error(`${config.id} failed Zod schema validation`);
        }
        return {
          extraction: parsed.data,
          tokensUsed: data.usage?.total_tokens ?? estimateRequestTokens(req.rawText),
        };
      } finally {
        clearTimeout(timer);
        req.signal?.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

export class AIGateway {
  private readonly breakers = new Map<string, CircuitBreaker>();

  constructor(
    private readonly adapters: AIProviderAdapter[] = [
      createOpenAICompatibleAdapter({
        id: 'groq',
        apiKeyEnv: 'GROQ_API_KEY',
        baseUrlEnv: 'GROQ_BASE_URL',
        defaultBaseUrl: 'https://api.groq.com/openai/v1',
        modelEnv: 'LLM_MODEL',
        defaultModel: 'openai/gpt-oss-20b',
      }),
      createOpenAICompatibleAdapter({
        id: 'fallback-openai-compat',
        apiKeyEnv: 'FALLBACK_LLM_API_KEY',
        baseUrlEnv: 'FALLBACK_LLM_BASE_URL',
        defaultBaseUrl: 'https://api.openai.com/v1',
        modelEnv: 'FALLBACK_LLM_MODEL',
        defaultModel: 'gpt-4o-mini',
      }),
    ],
    private readonly log: (event: string, meta: Record<string, unknown>) => void = () => {}
  ) {}

  private getBreaker(id: string): CircuitBreaker {
    let breaker = this.breakers.get(id);
    if (!breaker) {
      breaker = new CircuitBreaker();
      this.breakers.set(id, breaker);
    }
    return breaker;
  }

  async extract(req: GatewayExtractRequest): Promise<GatewayExtractResponse> {
    const warnings: string[] = [];
    const configured = this.adapters.filter((a) => a.isConfigured());
    if (configured.length === 0) {
      return {
        extraction: null,
        provider: 'local-rules',
        model: null,
        tokensUsed: 0,
        fallbackUsed: false,
        warnings: ['No AI provider configured; running in local rule engine mode.'],
      };
    }

    const budget = await consumeDailyTokenBudget(estimateRequestTokens(req.rawText));
    if (!budget.allowed) {
      return {
        extraction: null,
        provider: 'local-rules',
        model: null,
        tokensUsed: 0,
        fallbackUsed: true,
        warnings: ['Daily token budget exceeded; fell back to local rule engine.'],
      };
    }

    const overallDeadline = Date.now() + (req.deadlineMs ?? 15_000);

    for (let i = 0; i < configured.length; i += 1) {
      const adapter = configured[i];
      if (req.signal?.aborted) {
        warnings.push('AI request was cancelled; fell back to local rule engine.');
        break;
      }

      const breaker = this.getBreaker(adapter.id);
      if (breaker.isOpen()) {
        this.log('provider_circuit_open', { provider: adapter.id });
        warnings.push(`Provider ${adapter.id} circuit breaker open; trying fallback.`);
        continue;
      }

      const remainingMs = overallDeadline - Date.now();
      if (remainingMs <= 0) {
        warnings.push('AI gateway deadline exceeded; fell back to local rule engine.');
        break;
      }

      try {
        this.log('provider_selected', { provider: adapter.id, model: adapter.model, attempt: i + 1 });
        const result = await adapter.extract({
          ...req,
          timeoutMs: Math.min(remainingMs, 10_000),
        });
        breaker.recordSuccess();
        return {
          extraction: result.extraction,
          provider: adapter.id,
          model: adapter.model,
          tokensUsed: result.tokensUsed,
          fallbackUsed: i > 0,
          warnings,
        };
      } catch (err) {
        breaker.recordFailure();
        const msg = err instanceof Error ? err.message : 'Provider error';
        this.log('provider_failed', { provider: adapter.id, reason: msg });
        warnings.push(`${adapter.id} failed (${msg}); trying next fallback.`);
      }
    }

    return {
      extraction: null,
      provider: 'local-rules',
      model: null,
      tokensUsed: 0,
      fallbackUsed: true,
      warnings,
    };
  }
}

export const defaultAIGateway = new AIGateway();
