/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = process.cwd();
const SCAN_DIRS = ['apps', 'packages', 'scripts'];
const TEXT_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.cjs', '.mjs', '.json', '.md', '.css']);

// Common UTF-8-as-Latin1 mojibake sequences and replacement char U+FFFD
const MOJIBAKE_RE = /\uFFFD|\u00C3[\u0080-\u00BF]|\u00E2\u20AC[\u2122\u0153\u009D\u201C\u201D\u2018\u2019\u2022\u00A6]|\u00C2[\u00A0-\u00BF]/;

function walk(dir, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.next' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, results);
    } else if (TEXT_EXTS.has(path.extname(entry.name))) {
      results.push(full);
    }
  }
  return results;
}

const failures = [];
for (const dir of SCAN_DIRS) {
  for (const file of walk(path.join(ROOT, dir))) {
    const content = fs.readFileSync(file, 'utf8');
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (MOJIBAKE_RE.test(line)) {
        failures.push(`${path.relative(ROOT, file)}:${idx + 1}: ${line.trim().slice(0, 100)}`);
      }
    });
  }
}

if (failures.length > 0) {
  console.error('Encoding / mojibake check failed:\n' + failures.join('\n'));
  process.exit(1);
}

console.log('Encoding check passed (no mojibake or U+FFFD found).');
