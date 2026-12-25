/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('node:fs');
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

require('../packages/evaluation/src/benchmark.ts')
  .runBenchmark()
  .catch((error) => {
    console.error('Benchmark failed:', error instanceof Error ? error.message : 'unknown error');
    process.exitCode = 1;
  });
