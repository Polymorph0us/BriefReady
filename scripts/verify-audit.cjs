/* eslint-disable @typescript-eslint/no-require-imports */
const crypto = require('node:crypto');
const postgres = require('postgres');

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value).sort()) {
      if (value[k] !== undefined) out[k] = canonicalize(value[k]);
    }
    return out;
  }
  return value;
}

function hashEntry(e) {
  const payload = {
    orgId: e.org_id,
    projectId: e.project_id,
    seq: e.seq,
    action: e.action,
    actor: e.actor,
    entityType: e.entity_type,
    entityId: e.entity_id,
    metadata: e.metadata,
    prevHash: e.prev_hash,
    createdAt: e.created_at,
  };
  return crypto.createHash('sha256').update(JSON.stringify(canonicalize(payload)), 'utf8').digest('hex');
}

async function main() {
  const orgId = process.argv[2];
  const url =
    process.env.DATABASE_ADMIN_URL ||
    process.env.DATABASE_URL ||
    'postgres://briefready_admin:briefready_dev_password@localhost:5432/briefready';
  const sql = postgres(url, { max: 1 });
  try {
    const rows = orgId
      ? await sql`SELECT * FROM audit_chain WHERE org_id = ${orgId} ORDER BY seq ASC`
      : await sql`SELECT * FROM audit_chain ORDER BY org_id ASC, seq ASC`;

    let prevByOrg = new Map();
    let seqByOrg = new Map();
    for (const row of rows) {
      const expectedPrev = prevByOrg.get(row.org_id) || '0'.repeat(64);
      const expectedSeq = (seqByOrg.get(row.org_id) || 0) + 1;
      if (row.seq !== expectedSeq || row.prev_hash !== expectedPrev) {
        console.error(`FAIL: Broken chain for org=${row.org_id} at seq=${row.seq}`);
        process.exitCode = 1;
        return;
      }
      const recomputed = hashEntry(row);
      if (recomputed !== row.entry_hash) {
        console.error(`FAIL: Tampered entry hash for org=${row.org_id} at seq=${row.seq}`);
        process.exitCode = 1;
        return;
      }
      prevByOrg.set(row.org_id, row.entry_hash);
      seqByOrg.set(row.org_id, row.seq);
    }
    console.log(`PASS: Verified ${rows.length} audit entry(ies).`);
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
