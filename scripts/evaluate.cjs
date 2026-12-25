/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { loadEnvConfig } = require('@next/env');

loadEnvConfig(process.cwd());

require.extensions['.ts'] = function loadTypeScript(module, filename) {
  const source = fs.readFileSync(filename, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      resolveJsonModule: true,
    },
    fileName: filename,
  }).outputText;
  module._compile(output, filename);
};

const STATES = ['Confirmed', 'Unclear', 'Conflicting', 'Excluded', 'Missing'];

function emptyCounts() {
  const map = {};
  for (const s of STATES) map[s] = { tp: 0, fp: 0, fn: 0 };
  return map;
}

function pct(num, den) {
  if (den === 0) return 'n/a';
  return `${((num / den) * 100).toFixed(1)}%`;
}

function scoreCase(expected, predictions) {
  const counts = emptyCounts();
  const matchedPredIdx = new Set();

  for (const exp of expected) {
    let foundIdx = -1;
    for (let i = 0; i < predictions.length; i += 1) {
      if (matchedPredIdx.has(i)) continue;
      const pred = predictions[i];
      if (pred.state !== exp.state) continue;
      if (exp.quote && pred.quote) {
        if (pred.quote.toLowerCase().includes(exp.quote.toLowerCase()) ||
            exp.quote.toLowerCase().includes(pred.quote.toLowerCase())) {
          foundIdx = i;
          break;
        }
      } else if (exp.ruleId && pred.ruleId === exp.ruleId) {
        foundIdx = i;
        break;
      } else if (!exp.quote && !exp.ruleId) {
        foundIdx = i;
        break;
      }
    }
    if (foundIdx >= 0) {
      matchedPredIdx.add(foundIdx);
      counts[exp.state].tp += 1;
    } else {
      counts[exp.state].fn += 1;
    }
  }

  for (let i = 0; i < predictions.length; i += 1) {
    if (!matchedPredIdx.has(i)) {
      const s = predictions[i].state;
      if (counts[s]) counts[s].fp += 1;
    }
  }

  return counts;
}

function mergeCounts(acc, add) {
  for (const s of STATES) {
    acc[s].tp += add[s].tp;
    acc[s].fp += add[s].fp;
    acc[s].fn += add[s].fn;
  }
}

async function runMode(modeName, cases, deps) {
  const { mergeAndVerifyBrief, extractWithLLM, adaptBriefToPhase1 } = deps;
  const totals = emptyCounts();
  let unsupportedConfirmed = 0;
  let totalConfirmed = 0;
  let fallbacks = 0;

  for (const c of cases) {
    const source = c.sources[0];
    let llmExtraction = null;

    if (modeName === 'hybrid' || modeName === 'model') {
      const llm = await extractWithLLM(source.text, c.templateHint);
      if (!llm.extraction) {
        fallbacks += 1;
        if (modeName === 'model') continue;
      } else {
        llmExtraction = llm.extraction;
      }
    }

    const brief = mergeAndVerifyBrief({
      rawText: source.text,
      templateHint: c.templateHint,
      llmExtraction,
    });
    const adapted = adaptBriefToPhase1(brief, source, c.templateHint);
    unsupportedConfirmed += adapted.unsupportedConfirmedCount;
    totalConfirmed += adapted.predictions.filter((p) => p.state === 'Confirmed').length;
    mergeCounts(totals, scoreCase(c.expected, adapted.predictions));
  }

  return { modeName, totals, unsupportedConfirmed, totalConfirmed, fallbacks, evaluated: cases.length };
}

function formatSummaryTable(results) {
  const lines = [
    '# Phase 1 Evaluation Baseline',
    '',
    'Evaluated on `benchmarks/eval-100.json` (frozen `test` split = 40 cases; total = 100 cases).',
    '',
    '| Mode | Split | Unsupported-Confirmed | Confirmed P / R | Unclear P / R | Conflict Recall | Missing P / R |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];

  for (const r of results) {
    const c = r.totals;
    const row = [
      r.modeName,
      r.split,
      `${r.unsupportedConfirmed}/${r.totalConfirmed}`,
      `${pct(c.Confirmed.tp, c.Confirmed.tp + c.Confirmed.fp)} / ${pct(c.Confirmed.tp, c.Confirmed.tp + c.Confirmed.fn)}`,
      `${pct(c.Unclear.tp, c.Unclear.tp + c.Unclear.fp)} / ${pct(c.Unclear.tp, c.Unclear.tp + c.Unclear.fn)}`,
      pct(c.Conflicting.tp, c.Conflicting.tp + c.Conflicting.fn),
      `${pct(c.Missing.tp, c.Missing.tp + c.Missing.fp)} / ${pct(c.Missing.tp, c.Missing.tp + c.Missing.fn)}`,
    ];
    lines.push(`| ${row.join(' | ')} |`);
  }

  if (!process.env.GROQ_API_KEY) {
    lines.push(
      '',
      '> Note: `GROQ_API_KEY` was not set during this run, so `hybrid`, `model`, and `plain-prompt` live comparisons were skipped/fell back to `local`.'
    );
  }
  return lines.join('\n') + '\n';
}

async function main() {
  const { LabelledCaseSchema } = require('../packages/contracts/src/index.ts');
  const { mergeAndVerifyBrief, extractWithLLM } = require('../packages/core/src/index.ts');
  const { adaptBriefToPhase1 } = require('../packages/evaluation/src/index.ts');

  const raw = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), 'packages', 'evaluation', 'benchmarks', 'eval-100.json'), 'utf8')
  );
  const cases = raw.map((c) => LabelledCaseSchema.parse(c));
  const testSplit = cases.filter((c) => c.split === 'test');

  console.log(`Validated ${cases.length} cases (frozen test split: ${testSplit.length}).`);

  const deps = { mergeAndVerifyBrief, extractWithLLM, adaptBriefToPhase1 };
  const results = [];

  for (const [splitName, subset] of [
    ['test (frozen)', testSplit],
    ['all (100)', cases],
  ]) {
    const localRes = await runMode('local', subset, deps);
    results.push({ ...localRes, split: splitName });

    if (process.env.GROQ_API_KEY) {
      const hybridRes = await runMode('hybrid', subset, deps);
      results.push({ ...hybridRes, split: splitName });
    }
  }

  const md = formatSummaryTable(results);
  fs.writeFileSync(
    path.join(process.cwd(), 'packages', 'evaluation', 'benchmarks', 'phase1-baseline.md'),
    md,
    'utf8'
  );
  console.log(md);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
