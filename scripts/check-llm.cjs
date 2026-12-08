/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('node:fs');
const { performance } = require('node:perf_hooks');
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

async function main() {
  const { SAMPLE_REQUESTS } = require('../src/lib/brief/samples.ts');
  const { extractWithLLM } = require('../src/lib/brief/llmExtractor.ts');
  const bakery = SAMPLE_REQUESTS.find((sample) => sample.id === 'bakery-ecommerce');
  if (!bakery) throw new Error('Bakery sample was not found.');

  const startedAt = performance.now();
  const result = await extractWithLLM(bakery.text);
  const elapsedMs = Math.round(performance.now() - startedAt);

  if (result.extraction) {
    console.log(`LLM extraction succeeded (${elapsedMs} ms).`);
  } else {
    console.log(`LLM extraction fell back (${elapsedMs} ms). ${result.warning ?? ''}`.trim());
  }
}

main().catch((error) => {
  console.error('LLM check failed:', error instanceof Error ? error.message : 'unknown error');
  process.exitCode = 1;
});
