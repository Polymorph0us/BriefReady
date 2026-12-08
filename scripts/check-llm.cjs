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

  const modelOverride = process.argv[2];
  if (modelOverride) {
    if (!['openai/gpt-oss-20b', 'openai/gpt-oss-120b'].includes(modelOverride)) {
      throw new Error('Optional model must be openai/gpt-oss-20b or openai/gpt-oss-120b.');
    }
    process.env.LLM_MODEL = modelOverride;
  }

  const diagnostics = { failedGeneration: null, finishReason: null, usage: null };
  const originalFetch = global.fetch;
  global.fetch = async (...args) => {
    const response = await originalFetch(...args);
    try {
      const payload = await response.clone().json();
      diagnostics.failedGeneration =
        payload.failed_generation ?? payload.error?.failed_generation ?? null;
      diagnostics.finishReason =
        payload.choices?.[0]?.finish_reason ?? payload.finish_reason ?? null;
      const usage = payload.usage;
      diagnostics.usage = usage
        ? {
            prompt_tokens: usage.prompt_tokens ?? usage.input_tokens ?? null,
            completion_tokens: usage.completion_tokens ?? usage.output_tokens ?? null,
            total_tokens: usage.total_tokens ?? null,
            reasoning_tokens: usage.completion_tokens_details?.reasoning_tokens ?? null,
          }
        : null;
    } catch {
      // Leave diagnostics empty when Groq returns a non-JSON response.
    }
    return response;
  };

  const startedAt = performance.now();
  let result;
  try {
    result = await extractWithLLM(bakery.text, 'ecommerce');
  } finally {
    global.fetch = originalFetch;
  }
  const elapsedMs = Math.round(performance.now() - startedAt);

  if (result.extraction) {
    console.log(`LLM extraction succeeded (${elapsedMs} ms; model ${process.env.LLM_MODEL || 'openai/gpt-oss-20b'}).`);
  } else {
    console.log(`LLM extraction fell back (${elapsedMs} ms). ${result.warning ?? ''}`.trim());
  }
  const failedGeneration = diagnostics.failedGeneration == null
    ? 'unavailable'
    : String(diagnostics.failedGeneration).length === 0
      ? '(empty)'
      : String(diagnostics.failedGeneration)
          .replaceAll(process.env.GROQ_API_KEY || '\u0000', '[API key redacted]')
          .replaceAll(bakery.text, '[sample text redacted]')
          .slice(0, 10000);
  console.log(`failed_generation: ${failedGeneration}`);
  console.log(`finish_reason: ${diagnostics.finishReason ?? 'unavailable'}`);
  console.log(`token_usage: ${diagnostics.usage ? JSON.stringify(diagnostics.usage) : 'unavailable'}`);
}

main().catch((error) => {
  console.error('LLM check failed:', error instanceof Error ? error.message : 'unknown error');
  process.exitCode = 1;
});
