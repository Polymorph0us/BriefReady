import crypto from 'node:crypto';
import {
  ChangeClassification,
  ClaimView,
  DiffEntry,
  EffectiveRole,
  PermissionAction,
  Role,
  ScopeSearchResult,
  ScopeSearchStatus,
} from '@briefready/contracts';

// --- 2.1 / 5.2 Canonical Serialization, SHA-256 Hashing, & Semantic Diff ---

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      if (obj[key] !== undefined) {
        sorted[key] = canonicalizeValue(obj[key]);
      }
    }
    return sorted;
  }
  return value;
}

export function canonicalizeForHash(value: unknown): string {
  return JSON.stringify(canonicalizeValue(value));
}

export function computeCanonicalHash(value: unknown): string {
  const canonical = canonicalizeForHash(value);
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function canonicalClaimSnapshotForHash(claims: ClaimView[]) {
  return claims
    .map((c) => ({
      slotId: c.slotId,
      title: c.title.trim(),
      category: c.category,
      state: c.state,
      provenance: c.provenance,
      evidence: c.supportingEvidence
        .map((e) => ({ quote: e.quote, quoteStart: e.quoteStart, quoteEnd: e.quoteEnd }))
        .sort((a, b) => a.quoteStart - b.quoteStart || a.quote.localeCompare(b.quote)),
    }))
    .sort((a, b) => a.slotId.localeCompare(b.slotId) || a.title.localeCompare(b.title));
}

export function computeBaselineHash(claims: ClaimView[]): string {
  return computeCanonicalHash(canonicalClaimSnapshotForHash(claims));
}

export function computeSemanticDiff(params: {
  fromClaims: ClaimView[];
  toClaims: ClaimView[];
}): {
  entries: DiffEntry[];
  summary: { added: number; removed: number; modified: number; unchanged: number };
} {
  const fromBySlot = new Map<string, ClaimView>();
  const toBySlot = new Map<string, ClaimView>();

  for (const c of params.fromClaims) fromBySlot.set(c.slotId, c);
  for (const c of params.toClaims) toBySlot.set(c.slotId, c);

  const allSlots = Array.from(new Set([...fromBySlot.keys(), ...toBySlot.keys()])).sort();
  const entries: DiffEntry[] = [];
  let added = 0;
  let removed = 0;
  let modified = 0;
  let unchanged = 0;

  for (const slotId of allSlots) {
    const before = fromBySlot.get(slotId) ?? null;
    const after = toBySlot.get(slotId) ?? null;

    if (!before && after) {
      added += 1;
      entries.push({ slotId, kind: 'added', before: null, after, changedFields: ['created'] });
      continue;
    }
    if (before && !after) {
      removed += 1;
      entries.push({ slotId, kind: 'removed', before, after: null, changedFields: ['removed'] });
      continue;
    }
    if (before && after) {
      const changedFields: string[] = [];
      if (before.title !== after.title) changedFields.push('title');
      if (before.state !== after.state) changedFields.push('state');
      if (before.category !== after.category) changedFields.push('category');
      const evA = before.supportingEvidence.map((e) => e.quote).join('|');
      const evB = after.supportingEvidence.map((e) => e.quote).join('|');
      if (evA !== evB) changedFields.push('supportingEvidence');

      if (changedFields.length > 0) {
        modified += 1;
        entries.push({ slotId, kind: 'modified', before, after, changedFields });
      } else {
        unchanged += 1;
        entries.push({ slotId, kind: 'unchanged', before, after, changedFields: [] });
      }
    }
  }

  return { entries, summary: { added, removed, modified, unchanged } };
}

// --- 2.2 / 5.3 Permission Model ---

export function toEffectiveRole(role: Role | EffectiveRole): EffectiveRole {
  if (role === 'owner') return 'owner';
  if (role === 'admin' || role === 'member' || role === 'editor') return 'editor';
  if (role === 'external_client') return 'external_client';
  return 'viewer';
}

const ROLE_PERMISSIONS: Record<EffectiveRole, ReadonlySet<PermissionAction>> = {
  owner: new Set<PermissionAction>([
    'project:read',
    'project:write',
    'project:delete',
    'project:export',
    'baseline:create',
    'comment:read',
    'comment:write',
    'comment:delete',
    'share:create',
    'share:revoke',
    'approval:read',
    'audit:read',
    'change:classify',
    'change:review',
  ]),
  editor: new Set<PermissionAction>([
    'project:read',
    'project:write',
    'project:export',
    'baseline:create',
    'comment:read',
    'comment:write',
    'approval:read',
    'audit:read',
    'change:classify',
    'change:review',
  ]),
  viewer: new Set<PermissionAction>([
    'project:read',
    'comment:read',
    'approval:read',
    'audit:read',
  ]),
  external_client: new Set<PermissionAction>([
    'portal:access',
    'portal:answer',
    'approval:submit',
  ]),
};

export function hasPermission(role: Role | EffectiveRole, action: PermissionAction): boolean {
  const effective = toEffectiveRole(role);
  return ROLE_PERMISSIONS[effective].has(action);
}

// --- 5.4 Secure Share Tokens & Verification Codes ---

export function generateShareToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashSecretToken(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

export function verifySecretTokenHash(raw: string, expectedHashHex: string): boolean {
  const actual = Buffer.from(hashSecretToken(raw), 'hex');
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function generateVerificationCode(): string {
  const num = crypto.randomInt(100_000, 1_000_000);
  return String(num);
}

// --- 5.8 Hash-Linked Audit Chain ---

export const AUDIT_GENESIS_HASH = '0'.repeat(64);

export interface AuditHashPayload {
  orgId: string;
  projectId: string | null;
  seq: number;
  action: string;
  actor: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
  prevHash: string;
  createdAt: string;
}

export function computeAuditEntryHash(entry: AuditHashPayload): string {
  return computeCanonicalHash({
    orgId: entry.orgId,
    projectId: entry.projectId,
    seq: entry.seq,
    action: entry.action,
    actor: entry.actor,
    entityType: entry.entityType,
    entityId: entry.entityId,
    metadata: entry.metadata,
    prevHash: entry.prevHash,
    createdAt: entry.createdAt,
  });
}

export function verifyAuditChain(
  entries: Array<AuditHashPayload & { entryHash: string }>
): { valid: boolean; brokenAtSeq: number | null; reason: string | null } {
  const sorted = [...entries].sort((a, b) => a.seq - b.seq);
  let expectedPrevHash = AUDIT_GENESIS_HASH;
  let expectedSeq = 1;

  for (const entry of sorted) {
    if (entry.seq !== expectedSeq) {
      return {
        valid: false,
        brokenAtSeq: entry.seq,
        reason: `Sequence gap: expected seq ${expectedSeq}, found ${entry.seq}.`,
      };
    }
    if (entry.prevHash !== expectedPrevHash) {
      return {
        valid: false,
        brokenAtSeq: entry.seq,
        reason: `Broken previous-hash link at seq ${entry.seq}.`,
      };
    }
    const recomputed = computeAuditEntryHash(entry);
    if (recomputed !== entry.entryHash) {
      return {
        valid: false,
        brokenAtSeq: entry.seq,
        reason: `Hash mismatch (tampered entry) at seq ${entry.seq}.`,
      };
    }
    expectedPrevHash = entry.entryHash;
    expectedSeq += 1;
  }

  return { valid: true, brokenAtSeq: null, reason: null };
}

// --- 2.3 / 5.9 Change Classification (Four-Way, Evidence-Grounded) ---

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'want', 'need',
  'will', 'would', 'could', 'should', 'can', 'our', 'your', 'are', 'was', 'were',
  'please', 'also', 'add', 'make', 'about', 'into', 'like', 'just', 'some', 'very',
  'page', 'site', 'website', 'app', 'feature',
]);

function extractKeywords(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9$\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
    )
  );
}

export interface ChangeClassificationResult {
  classification: ChangeClassification;
  explanation: string;
  evidenceClaimIds: string[];
  evidenceQuotes: string[];
  abstained: boolean;
}

export function classifyIncomingRequest(params: {
  requestText: string;
  approvedClaims: ClaimView[];
}): ChangeClassificationResult {
  const text = params.requestText.trim();
  const reqTokens = extractKeywords(text);

  if (
    reqTokens.length < 2 ||
    /\b(maybe|perhaps|might|not\s+sure|tbd|something\s+nice|look\s+better)\b/i.test(text)
  ) {
    return {
      classification: 'UNCLEAR',
      explanation: 'Insufficient or ambiguous evidence in request to classify against baseline.',
      evidenceClaimIds: [],
      evidenceQuotes: [],
      abstained: true,
    };
  }

  const confirmedClaims = params.approvedClaims.filter((c) => c.state === 'Confirmed');
  if (confirmedClaims.length === 0) {
    return {
      classification: 'UNCLEAR',
      explanation: 'No approved confirmed claims exist in the baseline for comparison.',
      evidenceClaimIds: [],
      evidenceQuotes: [],
      abstained: true,
    };
  }

  const scored = confirmedClaims
    .map((c) => {
      const claimText = `${c.title} ${c.supportingEvidence.map((e) => e.quote).join(' ')}`.toLowerCase();
      const matched = reqTokens.filter((t) => claimText.includes(t));
      return { claim: c, overlap: matched.length / reqTokens.length, matched };
    })
    .filter((s) => s.matched.length > 0)
    .sort((a, b) => b.overlap - a.overlap);

  const top = scored[0];
  const isChangeModifier = /\b(change|update|replace|instead|expand|increase|switch|upgrade|also\s+support|modify|bigger|more)\b/i.test(
    text
  );

  if (!top) {
    return {
      classification: 'NEW_REQUEST',
      explanation: 'No matching claims found in the approved baseline; appears to be a new requirement.',
      evidenceClaimIds: [],
      evidenceQuotes: [],
      abstained: false,
    };
  }

  const quotes = top.claim.supportingEvidence.map((e) => e.quote);
  if (isChangeModifier || (top.overlap >= 0.25 && top.overlap < 0.7)) {
    return {
      classification: 'SCOPE_CHANGE',
      explanation: `Overlaps approved claim "${top.claim.title}" but modifies or expands its scope.`,
      evidenceClaimIds: [top.claim.id],
      evidenceQuotes: quotes,
      abstained: false,
    };
  }

  if (top.overlap >= 0.7) {
    return {
      classification: 'IN_SCOPE',
      explanation: `Substantially matches approved baseline claim "${top.claim.title}".`,
      evidenceClaimIds: [top.claim.id],
      evidenceQuotes: quotes,
      abstained: false,
    };
  }

  return {
    classification: 'UNCLEAR',
    explanation: 'Weak partial overlap with baseline; requires human review.',
    evidenceClaimIds: [top.claim.id],
    evidenceQuotes: quotes,
    abstained: true,
  };
}

// --- 5.11 "Was This Included?" Scope Search ---

export function searchApprovedScope(params: {
  question: string;
  approvedClaims: ClaimView[];
  baselineVersionId: string | null;
  baselineVersionNumber: number | null;
  baselineHash: string | null;
}): ScopeSearchResult {
  const qTokens = extractKeywords(params.question);
  const confirmedOnly = params.approvedClaims.filter((c) => c.state === 'Confirmed');

  if (qTokens.length === 0 || confirmedOnly.length === 0) {
    return {
      question: params.question,
      status: 'insufficient_evidence',
      explanation:
        confirmedOnly.length === 0
          ? 'No approved baseline claims are available to answer this question.'
          : 'Question contains insufficient specific terms to search approved scope.',
      baselineVersionId: params.baselineVersionId,
      baselineVersionNumber: params.baselineVersionNumber,
      baselineHash: params.baselineHash,
      matchedClaims: [],
    };
  }

  const matches = confirmedOnly
    .map((c) => {
      const claimText = `${c.title} ${c.supportingEvidence.map((e) => e.quote).join(' ')}`.toLowerCase();
      const hitTokens = qTokens.filter((t) => claimText.includes(t));
      return { claim: c, ratio: hitTokens.length / qTokens.length, hits: hitTokens.length };
    })
    .filter((m) => m.hits > 0)
    .sort((a, b) => b.ratio - a.ratio);

  if (matches.length === 0) {
    return {
      question: params.question,
      status: 'not_covered',
      explanation: 'No approved claim in this baseline covers the requested item.',
      baselineVersionId: params.baselineVersionId,
      baselineVersionNumber: params.baselineVersionNumber,
      baselineHash: params.baselineHash,
      matchedClaims: [],
    };
  }

  const best = matches[0];
  let status: ScopeSearchStatus = 'not_covered';
  if (best && best.ratio >= 0.7) {
    status = 'covered';
  } else if (best && best.ratio >= 0.3) {
    status = 'partially_covered';
  } else {
    status = 'insufficient_evidence';
  }

  return {
    question: params.question,
    status,
    explanation:
      status === 'covered'
        ? `Covered by approved baseline claim "${best!.claim.title}".`
        : status === 'partially_covered'
          ? `Partially overlaps approved claim "${best!.claim.title}"; verify specifics before committing.`
          : 'Weak overlap with approved scope; insufficient evidence to confirm inclusion.',
    baselineVersionId: params.baselineVersionId,
    baselineVersionNumber: params.baselineVersionNumber,
    baselineHash: params.baselineHash,
    matchedClaims: matches.slice(0, 5).map((m) => ({
      claimId: m.claim.id,
      slotId: m.claim.slotId,
      title: m.claim.title,
      evidenceQuotes: m.claim.supportingEvidence.map((e) => e.quote),
    })),
  };
}
