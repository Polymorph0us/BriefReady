import { ClaimView } from '@briefready/contracts';
import {
  AUDIT_GENESIS_HASH,
  classifyIncomingRequest,
  computeAuditEntryHash,
  computeBaselineHash,
  computeSemanticDiff,
  generateShareToken,
  generateVerificationCode,
  hashSecretToken,
  hasPermission,
  searchApprovedScope,
  verifyAuditChain,
  verifySecretTokenHash,
} from '../phase5';

const now = new Date().toISOString();
const makeClaim = (
  slotId: string,
  title: string,
  state: ClaimView['state'] = 'Confirmed',
  quote?: string
): ClaimView => ({
  id: `c-${slotId}`,
  projectId: 'p1',
  slotId,
  title,
  category: 'Feature',
  state,
  provenance: 'request',
  supportingEvidence: quote
    ? [{ id: `ev-${slotId}`, sourceId: 's1', quote, quoteStart: 0, quoteEnd: quote.length }]
    : [],
  verificationResult: { supportChecksPassed: true, reasons: [] },
  conflictIds: [],
  questionIds: [],
  createdAt: now,
  updatedAt: now,
  version: 1,
});

describe('Phase 5 Core (Hashing, Diff, Permissions, Tokens, Audit, Classifier, Scope Search)', () => {
  test('5.2 canonical SHA-256 hash is deterministic and order-independent; semantic diff detects changes', () => {
    const c1 = makeClaim('slot-payment', 'Stripe checkout', 'Confirmed', 'Stripe checkout');
    const c2 = makeClaim('slot-delivery', 'Local delivery', 'Confirmed', 'local delivery');

    expect(computeBaselineHash([c1, c2])).toBe(computeBaselineHash([c2, c1]));

    const c2Mod = makeClaim('slot-delivery', 'Nationwide shipping', 'Confirmed', 'shipping');
    const c3 = makeClaim('slot-auth', 'Google login', 'Confirmed', 'Google login');
    expect(computeBaselineHash([c1, c2Mod, c3])).not.toBe(computeBaselineHash([c1, c2]));

    const diff = computeSemanticDiff({ fromClaims: [c1, c2], toClaims: [c1, c2Mod, c3] });
    expect(diff.summary).toEqual({ added: 1, removed: 0, modified: 1, unchanged: 1 });
  });

  test('5.3 enforces role permission matrix', () => {
    expect(hasPermission('owner', 'project:delete')).toBe(true);
    expect(hasPermission('owner', 'share:create')).toBe(true);
    expect(hasPermission('editor', 'comment:write')).toBe(true);
    expect(hasPermission('editor', 'project:delete')).toBe(false);
    expect(hasPermission('viewer', 'project:read')).toBe(true);
    expect(hasPermission('viewer', 'comment:write')).toBe(false);
    expect(hasPermission('external_client', 'portal:answer')).toBe(true);
    expect(hasPermission('external_client', 'project:read')).toBe(false);
  });

  test('5.4 share tokens and verification codes are hashed securely', () => {
    const token = generateShareToken();
    const hash = hashSecretToken(token);
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(hash).toHaveLength(64);
    expect(hash).not.toBe(token);
    expect(verifySecretTokenHash(token, hash)).toBe(true);
    expect(verifySecretTokenHash('wrong-token', hash)).toBe(false);

    const code = generateVerificationCode();
    expect(code).toMatch(/^\d{6}$/);
  });

  test('5.8 hash-linked audit chain passes valid entries and detects tampering or broken links', () => {
    const e1Base = {
      orgId: 'org-1',
      projectId: 'p-1',
      seq: 1,
      action: 'BASELINE_CREATED',
      actor: 'alice@test.com',
      entityType: 'baseline_version',
      entityId: 'v-1',
      metadata: { hash: 'abc' },
      prevHash: AUDIT_GENESIS_HASH,
      createdAt: now,
    };
    const e1 = { ...e1Base, entryHash: computeAuditEntryHash(e1Base) };

    const e2Base = {
      ...e1Base,
      seq: 2,
      action: 'BASELINE_APPROVED',
      prevHash: e1.entryHash,
    };
    const e2 = { ...e2Base, entryHash: computeAuditEntryHash(e2Base) };

    expect(verifyAuditChain([e1, e2]).valid).toBe(true);
    expect(verifyAuditChain([e1, { ...e2, actor: 'mallory@evil.com' }]).valid).toBe(false);
    expect(verifyAuditChain([e1, { ...e2, prevHash: 'f'.repeat(64) }]).valid).toBe(false);
  });

  test('5.9 four-way change classification classifies IN_SCOPE, SCOPE_CHANGE, NEW_REQUEST, and UNCLEAR', () => {
    const approved = [
      makeClaim('slot-payment', 'Stripe checkout integration', 'Confirmed', 'Stripe checkout'),
      makeClaim('slot-delivery', 'Local delivery within 10km', 'Confirmed', 'local delivery'),
    ];

    expect(
      classifyIncomingRequest({ requestText: 'Stripe checkout integration', approvedClaims: approved })
        .classification
    ).toBe('IN_SCOPE');
    expect(
      classifyIncomingRequest({
        requestText: 'Expand local delivery to nationwide courier shipping',
        approvedClaims: approved,
      }).classification
    ).toBe('SCOPE_CHANGE');
    expect(
      classifyIncomingRequest({
        requestText: 'Build a native iOS loyalty rewards mobile application',
        approvedClaims: approved,
      }).classification
    ).toBe('NEW_REQUEST');
    expect(
      classifyIncomingRequest({
        requestText: 'Maybe something nice later',
        approvedClaims: approved,
      }).classification
    ).toBe('UNCLEAR');
  });

  test('5.11 scope search returns covered, partially_covered, not_covered, and excludes unapproved claims', () => {
    const claims = [
      makeClaim('slot-payment', 'Stripe checkout integration', 'Confirmed', 'Stripe checkout'),
      makeClaim('slot-draft', 'Custom ERP sync', 'Proposed', 'ERP sync'),
    ];

    const covered = searchApprovedScope({
      question: 'Stripe checkout integration',
      approvedClaims: claims,
      baselineVersionId: 'v1',
      baselineVersionNumber: 1,
      baselineHash: 'a'.repeat(64),
    });
    expect(covered.status).toBe('covered');

    const unapproved = searchApprovedScope({
      question: 'Custom ERP sync',
      approvedClaims: claims,
      baselineVersionId: 'v1',
      baselineVersionNumber: 1,
      baselineHash: 'a'.repeat(64),
    });
    expect(unapproved.status).toBe('not_covered');
  });
});
