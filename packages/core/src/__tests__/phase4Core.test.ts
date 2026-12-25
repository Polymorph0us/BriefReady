import { ClaimView, ConflictRecord, ProjectDto, ReplyChangeProposal } from '@briefready/contracts';
import {
  detectConflictsAgainstClaims,
  exportProjectAsDocx,
  exportProjectAsJson,
  exportProjectAsMarkdown,
  exportProjectAsPrintHtml,
  generateReplyProposals,
  getAcceptanceCriteriaOptions,
  parseConversationThread,
  planClarificationQuestions,
} from '../index';

describe('Phase 4 Core Modules (Thread, Planner, Reply Merge, Conflicts, Exports)', () => {
  test('4.1 parseConversationThread parses speakers, timestamps, and roles without auto-confirming', () => {
    const raw = [
      '[10:15 AM] Sarah (Client): We need an online store with Stripe.',
      'Me: Got it, any delivery radius?',
      '[10:20 AM] UnknownPerson: Maybe add a blog later.',
    ].join('\n');

    const msgs = parseConversationThread(raw);
    expect(msgs).toHaveLength(3);
    expect(msgs[0].speakerName).toBe('Sarah (Client)');
    expect(msgs[0].speakerRole).toBe('client');
    expect(msgs[0].sentAtRaw).toBe('10:15 AM');
    expect(msgs[1].speakerRole).toBe('team');
    expect(msgs[2].speakerRole).toBe('unknown');
  });

  test('4.5 & 4.7 planClarificationQuestions ranks by blocking impact, caps at 7, and generates acceptance criteria options', () => {
    const now = new Date().toISOString();
    const baseClaim = (id: string, title: string, state: ClaimView['state'], category: ClaimView['category']): ClaimView => ({
      id,
      projectId: 'p1',
      slotId: `slot-${id}`,
      title,
      category,
      state,
      provenance: 'request',
      supportingEvidence: state === 'Missing' ? [] : [{ id: `ev-${id}`, sourceId: 's1', quote: title, quoteStart: 0, quoteEnd: title.length }],
      verificationResult: { supportChecksPassed: true, reasons: [] },
      conflictIds: [],
      questionIds: [],
      createdAt: now,
      updatedAt: now,
      version: 1,
    });

    const claims: ClaimView[] = [
      baseClaim('c1', 'Payment gateway', 'Missing', 'Payments'),
      baseClaim('c2', 'Delivery rules', 'Missing', 'Fulfillment'),
      baseClaim('c3', 'fast loading', 'Proposed', 'Technical'),
      baseClaim('c4', 'user friendly', 'Unresolved', 'Design'),
      baseClaim('c5', 'responsive', 'Unresolved', 'Design'),
      baseClaim('c6', 'secure', 'Unresolved', 'Technical'),
      baseClaim('c7', 'Content copy', 'Missing', 'Content'),
      baseClaim('c8', 'Hosting', 'Missing', 'Technical'),
      baseClaim('c9', 'Domain', 'Missing', 'Technical'),
    ];
    const conflicts: ConflictRecord[] = [
      {
        id: 'cf-1',
        projectId: 'p1',
        slotId: 'slot-budget',
        comparisonType: 'typed',
        status: 'OPEN',
        reason: 'Budget $500 vs $2000',
        claimAId: 'c1',
        claimBId: null,
        evidenceAQuote: '$500',
        evidenceBQuote: '$2000',
        createdAt: now,
      },
    ];

    const planned = planClarificationQuestions({ claims, conflicts, existingQuestions: [] });
    expect(planned.length).toBe(7); // Max 7 per batch
    expect(planned[0].questionType).toBe('conflict');
    expect(planned[0].blockingImpact).toBe(10);
    expect(planned[0].orderingReason).toContain('10/10');

    const fastOpts = getAcceptanceCriteriaOptions('fast loading');
    expect(fastOpts.some((o) => o.measurableCriteria?.includes('2.0s'))).toBe(true);
  });

  test('4.2 & 4.6 detectConflictsAgainstClaims and generateReplyProposals never mutate confirmed claims', () => {
    const now = new Date().toISOString();
    const existing: ClaimView[] = [
      {
        id: 'c-pay',
        projectId: 'p1',
        slotId: 'slot-payment',
        title: 'Stripe checkout',
        category: 'Payments',
        state: 'Confirmed',
        provenance: 'request',
        supportingEvidence: [{ id: 'ev1', sourceId: 's1', quote: 'Stripe checkout', quoteStart: 0, quoteEnd: 15 }],
        verificationResult: { supportChecksPassed: true, reasons: [] },
        conflictIds: [],
        questionIds: [],
        createdAt: now,
        updatedAt: now,
        version: 1,
      },
      {
        id: 'c-budget',
        projectId: 'p1',
        slotId: 'slot-budget',
        title: 'Budget $500',
        category: 'Scope',
        state: 'Confirmed',
        provenance: 'request',
        supportingEvidence: [{ id: 'ev2', sourceId: 's1', quote: '$500', quoteStart: 20, quoteEnd: 24 }],
        verificationResult: { supportChecksPassed: true, reasons: [] },
        conflictIds: [],
        questionIds: [],
        createdAt: now,
        updatedAt: now,
        version: 1,
      },
    ];

    const replyText = 'Actually drop Stripe checkout. Budget is $2000 instead.';
    const conflicts = detectConflictsAgainstClaims({ existingClaims: existing, incomingText: replyText });
    expect(conflicts.some((c) => c.comparisonType === 'typed')).toBe(true);
    expect(conflicts.some((c) => c.comparisonType === 'semantic')).toBe(true);

    const proposals = generateReplyProposals({
      replySourceId: 's2',
      replyText,
      existingClaims: existing,
      openQuestions: [],
    });
    expect(proposals).toHaveLength(2);
    expect(proposals[0].changeType).toBe('exclude');
    // Original claims remain untouched
    expect(existing[0].state).toBe('Confirmed');
  });

  test('4.12 exports consistent Markdown, Print HTML, JSON, and DOCX excluding rejected proposals', async () => {
    const now = new Date().toISOString();
    const project: ProjectDto = {
      id: 'p1',
      orgId: 'o1',
      name: 'Bakery Brief',
      description: null,
      templateHint: 'ecommerce',
      version: 3,
      createdAt: now,
      updatedAt: now,
    };
    const claims: ClaimView[] = [
      {
        id: 'c1',
        projectId: 'p1',
        slotId: 'slot-payment',
        title: 'Stripe checkout',
        category: 'Payments',
        state: 'Confirmed',
        provenance: 'request',
        supportingEvidence: [{ id: 'ev1', sourceId: 's1', quote: 'Stripe checkout', quoteStart: 0, quoteEnd: 15 }],
        verificationResult: { supportChecksPassed: true, reasons: [] },
        conflictIds: [],
        questionIds: [],
        createdAt: now,
        updatedAt: now,
        version: 1,
      },
    ];
    const proposals: ReplyChangeProposal[] = [
      {
        id: 'prop-acc',
        projectId: 'p1',
        replySourceId: 's2',
        slotId: 'slot-delivery',
        proposedValue: 'Local delivery within 10km',
        changeType: 'add',
        supportingQuote: 'within 10km',
        explanation: 'Accepted delivery radius',
        validationResult: { supported: true, reasons: [] },
        status: 'ACCEPTED',
        createdAt: now,
      },
      {
        id: 'prop-rej',
        projectId: 'p1',
        replySourceId: 's2',
        slotId: 'slot-mobile',
        proposedValue: 'Rejected iOS App',
        changeType: 'add',
        supportingQuote: 'iOS app',
        explanation: 'Rejected by user',
        validationResult: { supported: true, reasons: [] },
        status: 'REJECTED',
        createdAt: now,
      },
    ];

    const input = { project, claims, conflicts: [], questions: [], proposals };
    const md = exportProjectAsMarkdown(input);
    const json = exportProjectAsJson(input);
    const html = exportProjectAsPrintHtml(input);
    const docxBuf = await exportProjectAsDocx(input);

    expect(md).toContain('Project Version: `v3`');
    expect(md).toContain('Local delivery within 10km');
    expect(md).not.toContain('Rejected iOS App');
    expect(json).toContain('"projectVersion": 3');
    expect(html).toContain('Bakery Brief');
    expect(docxBuf.byteLength).toBeGreaterThan(500);
  });
});
