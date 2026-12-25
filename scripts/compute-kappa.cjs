/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('node:fs');

/**
 * Computes unweighted Cohen's kappa between two label arrays.
 * Usage: node scripts/compute-kappa.cjs <labellerA.json> <labellerB.json>
 */
function computeCohensKappa(labelsA, labelsB) {
  if (labelsA.length !== labelsB.length || labelsA.length === 0) {
    throw new Error('Label arrays must be non-empty and have equal length.');
  }
  const n = labelsA.length;
  const categories = Array.from(new Set([...labelsA, ...labelsB]));
  let agree = 0;
  const countA = Object.create(null);
  const countB = Object.create(null);

  for (let i = 0; i < n; i += 1) {
    if (labelsA[i] === labelsB[i]) agree += 1;
    countA[labelsA[i]] = (countA[labelsA[i]] || 0) + 1;
    countB[labelsB[i]] = (countB[i] || 0) + 1;
  }

  const po = agree / n;
  let pe = 0;
  for (const cat of categories) {
    pe += ((countA[cat] || 0) / n) * ((countB[cat] || 0) / n);
  }
  if (pe === 1) return 1;
  return (po - pe) / (1 - pe);
}

if (require.main === module) {
  const [, , fileA, fileB] = process.argv;
  if (!fileA || !fileB) {
    console.log('Usage: node scripts/compute-kappa.cjs <labellerA.json> <labellerB.json>');
    process.exit(0);
  }
  const a = JSON.parse(fs.readFileSync(fileA, 'utf8'));
  const b = JSON.parse(fs.readFileSync(fileB, 'utf8'));
  const kappa = computeCohensKappa(a, b);
  console.log(`Cohen's kappa: ${kappa.toFixed(3)} (target >= 0.700)`);
}

module.exports = { computeCohensKappa };
