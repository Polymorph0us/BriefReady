import { performance } from 'node:perf_hooks';
import { mergeAndVerifyBrief } from './mergeAndVerify';
import { extractWithLLM } from './llmExtractor';
import cases from '../../../benchmarks/cases.json';
import { RequirementCategory, RequirementItem, RequirementStatus, VagueTermFilter } from './schema';

export interface BenchmarkCase {
  id: string;
  split: 'tuning' | 'holdout';
  templateHint: VagueTermFilter;
  text: string;
  expected: Record<RequirementStatus, string[]>;
}

type BucketMetrics = {
  expected: number;
  predicted: number;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  precision: number | null;
  recall: number | null;
  f1: number | null;
};

type Evaluation = {
  buckets: Record<RequirementStatus, BucketMetrics>;
  overallF1: number | null;
  inventedConfirmed: number;
  nonVerbatimConfirmed: number;
};

const MISSING_TOPIC_RULES: Record<
  string,
  { category: RequirementCategory; aliases: RegExp }
> = {
  payment: {
    category: 'Payments',
    aliases: /\b(payment|checkout|gateway|processor|stripe|paypal|razorpay)\b/i,
  },
  delivery: {
    category: 'Fulfillment',
    aliases: /\b(delivery|shipping|pickup|fulfillment|courier)\b/i,
  },
  content: {
    category: 'Content',
    aliases: /\b(content|copy|photo|photograph|image|brand)\b/i,
  },
  deadline: {
    category: 'Timeline',
    aliases: /\b(deadline|launch|timeline|date|milestone|target)\b/i,
  },
  budget: {
    category: 'Scope',
    aliases: /\b(budget|cost|price|pricing|maintenance|retainer)\b/i,
  },
  auth: {
    category: 'Technical',
    aliases: /\b(auth|account|login|role|permission|access)\b/i,
  },
};

function normalizeQuote(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

function itemSupportsMissingTopic(item: RequirementItem, topic: string): boolean {
  const rule = MISSING_TOPIC_RULES[topic];
  return Boolean(
    rule &&
      item.category === rule.category &&
      rule.aliases.test(`${item.title} ${item.reason ?? ''} ${item.question ?? ''}`)
  );
}

function matchExpected(
  expected: string[],
  predicted: RequirementItem[],
  status: RequirementStatus
): { matches: number; unmatchedPredictions: RequirementItem[] } {
  const used = new Set<number>();
  let matches = 0;

  for (const expectation of expected) {
    const expectedValue = normalizeQuote(expectation);
    const found = predicted.findIndex((item, index) => {
      if (used.has(index)) return false;
      if (status === 'missing') return itemSupportsMissingTopic(item, expectation);
      return item.quote !== undefined && normalizeQuote(item.quote) === expectedValue;
    });
    if (found !== -1) {
      used.add(found);
      matches += 1;
    }
  }

  return {
    matches,
    unmatchedPredictions: predicted.filter((_, index) => !used.has(index)),
  };
}

function metric(expected: number, predicted: number, truePositives: number): BucketMetrics {
  const falsePositives = predicted - truePositives;
  const falseNegatives = expected - truePositives;
  const precision = predicted === 0 ? (expected === 0 ? 1 : 0) : truePositives / predicted;
  const recall = expected === 0 ? (predicted === 0 ? 1 : 0) : truePositives / expected;
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return {
    expected,
    predicted,
    truePositives,
    falsePositives,
    falseNegatives,
    precision,
    recall,
    f1,
  };
}

export function evaluateBenchmarkCase(
  benchmarkCase: BenchmarkCase,
  items: RequirementItem[],
  rawText = benchmarkCase.text
): Evaluation {
  const statuses: RequirementStatus[] = ['confirmed', 'unclear', 'missing'];
  const buckets = {} as Record<RequirementStatus, BucketMetrics>;
  let totalExpected = 0;
  let totalPredicted = 0;
  let totalTruePositives = 0;
  let inventedConfirmed = 0;
  let nonVerbatimConfirmed = 0;

  for (const status of statuses) {
    const expected = benchmarkCase.expected[status];
    const predicted = items.filter((item) => item.status === status);
    const { matches, unmatchedPredictions } = matchExpected(expected, predicted, status);
    buckets[status] = metric(expected.length, predicted.length, matches);
    totalExpected += expected.length;
    totalPredicted += predicted.length;
    totalTruePositives += matches;
    if (status === 'confirmed') {
      inventedConfirmed += unmatchedPredictions.length;
      nonVerbatimConfirmed += predicted.filter((item) => !item.quote || !rawText.includes(item.quote)).length;
    }
  }

  const precision = totalPredicted === 0 ? (totalExpected === 0 ? 1 : 0) : totalTruePositives / totalPredicted;
  const recall = totalExpected === 0 ? (totalPredicted === 0 ? 1 : 0) : totalTruePositives / totalExpected;

  return {
    buckets,
    overallF1: precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall),
    inventedConfirmed,
    nonVerbatimConfirmed,
  };
}

function aggregateEvaluations(evaluations: Evaluation[]): Evaluation {
  const statuses: RequirementStatus[] = ['confirmed', 'unclear', 'missing'];
  const buckets = {} as Record<RequirementStatus, BucketMetrics>;
  if (evaluations.length === 0) {
    for (const status of statuses) {
      buckets[status] = {
        expected: 0,
        predicted: 0,
        truePositives: 0,
        falsePositives: 0,
        falseNegatives: 0,
        precision: null,
        recall: null,
        f1: null,
      };
    }
    return {
      buckets,
      overallF1: null,
      inventedConfirmed: 0,
      nonVerbatimConfirmed: 0,
    };
  }
  for (const status of statuses) {
    const totals = evaluations.reduce(
      (acc, evaluation) => {
        const bucket = evaluation.buckets[status];
        acc.expected += bucket.expected;
        acc.predicted += bucket.predicted;
        acc.truePositives += bucket.truePositives;
        return acc;
      },
      { expected: 0, predicted: 0, truePositives: 0 }
    );
    buckets[status] = metric(totals.expected, totals.predicted, totals.truePositives);
  }
  const totals = statuses.reduce(
    (acc, status) => {
      const bucket = buckets[status];
      acc.expected += bucket.expected;
      acc.predicted += bucket.predicted;
      acc.truePositives += bucket.truePositives;
      return acc;
    },
    { expected: 0, predicted: 0, truePositives: 0 }
  );
  const precision = totals.predicted === 0 ? (totals.expected === 0 ? 1 : 0) : totals.truePositives / totals.predicted;
  const recall = totals.expected === 0 ? (totals.predicted === 0 ? 1 : 0) : totals.truePositives / totals.expected;
  return {
    buckets,
    overallF1: precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall),
    inventedConfirmed: evaluations.reduce((sum, evaluation) => sum + evaluation.inventedConfirmed, 0),
    nonVerbatimConfirmed: evaluations.reduce((sum, evaluation) => sum + evaluation.nonVerbatimConfirmed, 0),
  };
}

function percentile(values: number[], quantile: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(quantile * sorted.length) - 1];
}

function formatMetric(value: number | null): string {
  return value === null ? 'n/a' : `${(value * 100).toFixed(1)}%`;
}

function printReport(
  mode: string,
  split: string,
  results: Array<{ evaluation: Evaluation; elapsedMs: number }>,
  fallbacks = 0
): void {
  const aggregate = aggregateEvaluations(results.map((result) => result.evaluation));
  const times = results.map((result) => result.elapsedMs);
  console.log(`\n${mode} / ${split} (evaluated ${results.length}${fallbacks ? `; LLM fallbacks ${fallbacks}` : ''})`);
  console.log('bucket      precision  recall     F1');
  for (const status of ['confirmed', 'unclear', 'missing'] as const) {
    const bucket = aggregate.buckets[status];
    console.log(
      `${status.padEnd(11)} ${formatMetric(bucket.precision).padEnd(10)} ${formatMetric(bucket.recall).padEnd(10)} ${formatMetric(bucket.f1)}`
    );
  }
  console.log(`overall F1: ${formatMetric(aggregate.overallF1)}`);
  console.log(`invented Confirmed (unmatched to expected): ${results.length ? aggregate.inventedConfirmed : 'n/a'}`);
  console.log(`non-verbatim Confirmed after quote gate: ${results.length ? aggregate.nonVerbatimConfirmed : 'n/a'}`);
  console.log(
    `response time ms: mean ${times.length ? (times.reduce((sum, value) => sum + value, 0) / times.length).toFixed(1) : 'n/a'}, p50 ${percentile(times, 0.5)?.toFixed(1) ?? 'n/a'}, p95 ${percentile(times, 0.95)?.toFixed(1) ?? 'n/a'}`
  );
}

export async function runBenchmark(): Promise<void> {
  const benchmarkCases = cases as BenchmarkCase[];
  if (benchmarkCases.length !== 30 || benchmarkCases.filter((item) => item.split === 'holdout').length !== 10) {
    throw new Error('Benchmark corpus must contain 30 cases with exactly 10 holdout cases.');
  }
  console.log('Matching: Confirmed and Unclear match one-to-one on case-insensitive exact quote text (whitespace collapsed). Missing matches one-to-one on category plus a fixed topic alias list in its title/reason/question. Unmatched predictions are false positives; unmatched expectations are false negatives. Overall F1 is micro-averaged across all buckets.');

  const localResults: Array<{ benchmarkCase: BenchmarkCase; evaluation: Evaluation; elapsedMs: number }> = [];
  for (const benchmarkCase of benchmarkCases) {
    const startedAt = performance.now();
    const brief = mergeAndVerifyBrief({
      rawText: benchmarkCase.text,
      templateHint: benchmarkCase.templateHint,
      vagueTermFilter: benchmarkCase.templateHint,
    });
    localResults.push({
      benchmarkCase,
      evaluation: evaluateBenchmarkCase(benchmarkCase, brief.items),
      elapsedMs: performance.now() - startedAt,
    });
  }
  for (const split of ['tuning', 'holdout'] as const) {
    const selected = localResults.filter((result) => result.benchmarkCase.split === split);
    printReport('local-rules', split, selected);
  }
  printReport('local-rules', 'all', localResults);

  const llmResults: Array<{ benchmarkCase: BenchmarkCase; evaluation: Evaluation; elapsedMs: number }> = [];
  const fallbackTimes: Array<{ split: BenchmarkCase['split']; elapsedMs: number }> = [];
  let fallbacks = 0;
  const hasKey = Boolean(process.env.GROQ_API_KEY);
  console.log(`\nLLM benchmark: ${hasKey ? 'key configured; requests will be paced at one per 6.2 seconds' : 'no API key configured; LLM calls will report as fallbacks and will not enter LLM metrics'}`);
  for (let index = 0; index < benchmarkCases.length; index += 1) {
    const benchmarkCase = benchmarkCases[index];
    const startedAt = performance.now();
    const result = await extractWithLLM(benchmarkCase.text, benchmarkCase.templateHint);
    const elapsedMs = performance.now() - startedAt;
    if (!result.extraction) {
      fallbacks += 1;
      fallbackTimes.push({ split: benchmarkCase.split, elapsedMs });
      console.log(`${benchmarkCase.id}: fallback (excluded from LLM metrics)`);
    } else {
      const brief = mergeAndVerifyBrief({
        rawText: benchmarkCase.text,
        templateHint: benchmarkCase.templateHint,
        vagueTermFilter: benchmarkCase.templateHint,
        llmExtraction: result.extraction,
      });
      llmResults.push({
        benchmarkCase,
        evaluation: evaluateBenchmarkCase(benchmarkCase, brief.items),
        elapsedMs: performance.now() - startedAt,
      });
      console.log(`${benchmarkCase.id}: LLM result`);
    }
    if (hasKey && index < benchmarkCases.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 6200));
    }
  }
  for (const split of ['tuning', 'holdout'] as const) {
    const selected = llmResults.filter((result) => result.benchmarkCase.split === split);
    const splitFallbacks = benchmarkCases.filter((item) => item.split === split).length - selected.length;
    printReport('hybrid-llm results', split, selected, splitFallbacks);
  }
  printReport('hybrid-llm results', 'all', llmResults, fallbacks);
  console.log(`LLM fallbacks excluded from LLM scoring: ${fallbacks}/${benchmarkCases.length}`);
  const fallbackMean = (times: number[]) =>
    times.length ? (times.reduce((sum, value) => sum + value, 0) / times.length).toFixed(1) : 'n/a';
  console.log(`LLM fallback response time ms: tuning ${fallbackMean(fallbackTimes.filter((item) => item.split === 'tuning').map((item) => item.elapsedMs))}, holdout ${fallbackMean(fallbackTimes.filter((item) => item.split === 'holdout').map((item) => item.elapsedMs))}, all ${fallbackMean(fallbackTimes.map((item) => item.elapsedMs))}`);
}
