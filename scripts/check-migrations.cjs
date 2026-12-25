/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('node:fs');
const path = require('node:path');

const migrationsDir = path.join(process.cwd(), 'apps', 'api', 'src', 'db', 'migrations');
const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();

// Backward-compatible migration discipline (2.11): disallow destructive DROP TABLE/COLUMN
const DESTRUCTIVE_RE = /\bDROP\s+(TABLE|COLUMN)\b/i;

for (const file of files) {
  const content = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
  if (DESTRUCTIVE_RE.test(content)) {
    console.error(`Migration discipline check failed in ${file}: destructive DROP TABLE/COLUMN is disallowed.`);
    process.exit(1);
  }
}

console.log(`Migration discipline check passed (${files.length} migration file(s) verified).`);
