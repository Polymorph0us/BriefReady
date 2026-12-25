import { POST } from '@/app/api/analyze/route';
import { BriefAnalysisSchema } from '@briefready/contracts';

describe('POST /api/analyze', () => {
  const originalKey = process.env.GROQ_API_KEY;

  beforeEach(() => {
    delete process.env.GROQ_API_KEY;
  });

  afterAll(() => {
    if (originalKey !== undefined) {
      process.env.GROQ_API_KEY = originalKey;
    } else {
      delete process.env.GROQ_API_KEY;
    }
  });

  test('returns 200 and a valid BriefAnalysis payload for a normal request', async () => {
    const req = new Request('http://localhost:3000/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.1' },
      body: JSON.stringify({
        rawText: 'We need an e-commerce website where customers can view our menu and order online.',
        templateHint: 'ecommerce',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(BriefAnalysisSchema.safeParse(json).success).toBe(true);
    expect(json.mode).toBe('local');
  });

  test('applies the selected industry word filter in local mode', async () => {
    const req = new Request('http://localhost:3000/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.21' },
      body: JSON.stringify({
        rawText: 'We need a scalable web portal for our staff.',
        templateHint: 'saas',
      }),
    });

    const res = await POST(req);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.items.some((item: { quote?: string; status: string }) => item.status === 'unclear' && item.quote === 'scalable')).toBe(true);
  });

  test('accepts a manual word-filter override separate from the project type', async () => {
    const req = new Request('http://localhost:3000/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.22' },
      body: JSON.stringify({
        rawText: 'We need a scalable web portal for our team.',
        templateHint: 'ecommerce',
        vagueTermFilter: 'saas',
      }),
    });

    const response = await POST(req);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.items.some((item: { quote?: string; status: string }) => item.status === 'unclear' && item.quote === 'scalable')).toBe(true);
  });

  test('returns 400 on malformed JSON body', async () => {
    const req = new Request('http://localhost:3000/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.2' },
      body: '{bad json',
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  test('returns 400 when rawText is shorter than 10 characters', async () => {
    const req = new Request('http://localhost:3000/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.3' },
      body: JSON.stringify({ rawText: 'short' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  test('returns 413 when raw HTTP body exceeds payload limit', async () => {
    const req = new Request('http://localhost:3000/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.4' },
      body: JSON.stringify({ rawText: 'a'.repeat(45_000) }),
    });

    const res = await POST(req);
    expect(res.status).toBe(413);
  });

  test('returns 429 when rate limit is exceeded for a single IP', async () => {
    const ip = '10.0.0.99';
    for (let i = 0; i < 20; i += 1) {
      const req = new Request('http://localhost:3000/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
        body: JSON.stringify({ rawText: 'Build an online store with menu display.' }),
      });
      const res = await POST(req);
      expect(res.status).toBe(200);
    }

    const blockedReq = new Request('http://localhost:3000/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify({ rawText: 'Build an online store with menu display.' }),
    });
    const blockedRes = await POST(blockedReq);
    expect(blockedRes.status).toBe(429);
    expect(blockedRes.headers.get('Retry-After')).toBe('60');
  });

  test('configures Content-Security-Policy and security headers in next.config.ts', async () => {
    const nextConfig = (await import('../../../../next.config')).default;
    const headerRules = await nextConfig.headers!();
    const headers = headerRules[0].headers;
    const csp = headers.find((h) => h.key === 'Content-Security-Policy');
    expect(csp).toBeDefined();
    expect(csp?.value).toContain("default-src 'self'");
    expect(csp?.value).toContain("frame-ancestors 'none'");
    expect(headers.some((h) => h.key === 'X-Frame-Options' && h.value === 'DENY')).toBe(true);
    expect(headers.some((h) => h.key === 'X-Content-Type-Options' && h.value === 'nosniff')).toBe(true);
  });
});
