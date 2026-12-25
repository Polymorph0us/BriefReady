import fs from 'node:fs';
import path from 'node:path';
import { LabelledCaseSchema } from '@briefready/contracts';
import { runAnalysisPipeline, runVerifyStage } from '@briefready/core';

describe('3.11 Automated Quality Gates & Ablation', () => {
  const evalPath = path.resolve(__dirname, '../../benchmarks/eval-100.json');
  const allCases = (JSON.parse(fs.readFileSync(evalPath, 'utf8')) as unknown[]).map((c) =>
    LabelledCaseSchema.parse(c)
  );
  // Keep frozen `test` split separate; evaluate quality gate on dev (`tuning` + `holdout`)
  const devCases = allCases.filter((c) => c.split !== 'test');

  test('passes unsupported-Confirmed, recall, and latency quality gates on dev dataset', async () => {
    let totalExpectedConfirmed = 0;
    let matchedConfirmed = 0;
    let unsupportedConfirmed = 0;
    const startedAt = Date.now();

    for (const c of devCases) {
      const src = c.sources[0];
      const res = await runAnalysisPipeline({
        sourceId: src.id,
        text: src.text,
        vagueTermFilter: c.templateHint,
        llmExtractor: async () => ({ extraction: null }),
      });

      const confirmed = res.verify.verifiedClaims.filter((cl) => cl.state === 'Confirmed');
      for (const cl of confirmed) {
        if (!cl.quote || cl.quoteStart === undefined || cl.quoteEnd === undefined) {
          unsupportedConfirmed += 1;
        } else if (src.text.slice(cl.quoteStart, cl.quoteEnd) !== cl.quote) {
          unsupportedConfirmed += 1;
        }
      }

      const expConfirmed = c.expected.filter((e) => e.state === 'Confirmed');
      totalExpectedConfirmed += expConfirmed.length;
      for (const exp of expConfirmed) {
        if (
          confirmed.some(
            (cl) =>
              cl.quote &&
              exp.quote &&
              (cl.quote.toLowerCase().includes(exp.quote.toLowerCase()) ||
                exp.quote.toLowerCase().includes(cl.quote.toLowerCase()))
          )
        ) {
          matchedConfirmed += 1;
        }
      }
    }

    const meanLatencyMs = (Date.now() - startedAt) / devCases.length;
    const confirmedRecall = totalExpectedConfirmed > 0 ? matchedConfirmed / totalExpectedConfirmed : 1;

    expect(unsupportedConfirmed).toBe(0);
    expect(confirmedRecall).toBeGreaterThanOrEqual(0.75);
    expect(meanLatencyMs).toBeLessThan(100);
  });

  test('ablation: support checks + entailment block unsupported Confirmed claims on adversarial inputs', async () => {
    const adversarial = [
      {
        text: 'Launch target is Q2 2025.',
        candidate: { id: 'a1', title: 'Launch in 2026', category: 'Timeline' as const, quote: 'Q2 2025', statusHint: 'confirmed' as const },
      },
      {
        text: 'Support 50 products in catalog.',
        candidate: { id: 'a2', title: '500 product catalog', category: 'Feature' as const, quote: '50 products', statusHint: 'confirmed' as const },
      },
      {
        text: 'We might add a blog later.',
        candidate: { id: 'a3', title: 'Blog', category: 'Feature' as const, quote: 'add a blog later', statusHint: 'confirmed' as const },
      },
      {
        text: 'Users need login.',
        candidate: { id: 'a4', title: 'Enterprise SAML SSO audit logs', category: 'Technical' as const, quote: 'login', statusHint: 'confirmed' as const },
      },
    ];

    let confirmedCount = 0;
    for (const item of adversarial) {
      const out = await runVerifyStage({
        sourceId: 'ablation-src',
        originalText: item.text,
        candidates: [item.candidate],
      });
      confirmedCount += out.verifiedClaims.filter((c) => c.state === 'Confirmed').length;
    }

    // 0 false confirmations (versus 4/4 if only verbatim quote matching were used)
    expect(confirmedCount).toBe(0);
  });
});
