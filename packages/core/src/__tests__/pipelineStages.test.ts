import {
  runDetectConflictsStage,
  runDraftQuestionsStage,
  runExtractStage,
  runMapSlotsStage,
  runSegmentStage,
  runVerifyStage,
  runAnalysisPipeline,
} from '../pipelineStages';

describe('3.2 Independent AI Pipeline Stages', () => {
  const sampleText =
    'We need an online store with Stripe checkout. Make the design modern. No mobile app.';

  test('Stage 1 (Segment) produces exact non-overlapping offsets', () => {
    const out = runSegmentStage({ sourceId: 'src-1', text: sampleText });
    expect(out.segments).toHaveLength(3);
    for (const seg of out.segments) {
      expect(sampleText.slice(seg.start, seg.end)).toBe(seg.text);
    }
  });

  test('Stage 2 (Extract) & Stage 3 (Verify) reject fabricated LLM quotes', async () => {
    const segOut = runSegmentStage({ sourceId: 'src-1', text: sampleText });
    const extractOut = await runExtractStage(
      {
        sourceId: 'src-1',
        redactedText: sampleText,
        segments: segOut.segments,
        vagueTermFilter: 'ecommerce',
      },
      {
        llmExtractor: async () => ({
          extraction: {
            projectTitle: 'Store',
            clientSummary: 'Summary',
            confirmed: [
              { title: 'Stripe checkout', category: 'Payments', quote: 'Stripe checkout' },
              { title: 'Fake ERP', category: 'Technical', quote: 'custom SAP ERP sync' },
            ],
            unclear: [],
            vagueTermVerdicts: [],
            missing: [],
          },
        }),
      }
    );

    const verifyOut = await runVerifyStage({
      sourceId: 'src-1',
      originalText: sampleText,
      candidates: extractOut.candidates,
    });

    expect(verifyOut.rejectedCount).toBe(1);
    expect(verifyOut.verifiedClaims).toHaveLength(1);
    expect(verifyOut.verifiedClaims[0].state).toBe('Confirmed');
    expect(verifyOut.verifiedClaims[0].quote).toBe('Stripe checkout');
  });

  test('Stage 4 (Map Slots), Stage 5 (Detect Conflicts), & Stage 6 (Draft Questions) run independently', () => {
    const mapOut = runMapSlotsStage({
      sourceId: 'src-1',
      originalText:
        'We need a multi-vendor marketplace with mobile app and real-time sync for $500 in 3 days.',
      vagueTermFilter: 'ecommerce',
      verifiedClaims: [
        {
          id: 'c-1',
          title: 'Marketplace',
          category: 'Feature',
          state: 'Confirmed',
          quote: 'multi-vendor marketplace',
          quoteStart: 10,
          quoteEnd: 34,
          supportChecksPassed: true,
          risky: false,
        },
      ],
    });

    expect(mapOut.mappedClaims.some((c) => c.state === 'Missing' && c.ruleId === 'RULE-ECOM-PAYMENT')).toBe(
      true
    );

    const conflictOut = runDetectConflictsStage({
      sourceId: 'src-1',
      originalText:
        'We need a multi-vendor marketplace with mobile app and real-time sync for $500 in 3 days.',
      mappedClaims: mapOut.mappedClaims,
    });
    expect(conflictOut.conflicts.length).toBeGreaterThanOrEqual(2);
    expect(conflictOut.conflicts.every((c) => c.state === 'Conflicting')).toBe(true);

    const qOut = runDraftQuestionsStage({
      claims: mapOut.mappedClaims,
      conflicts: conflictOut.conflicts,
    });
    expect(qOut.questions.length).toBeGreaterThan(0);
    expect(qOut.questions.some((q) => q.sourceType === 'conflicting')).toBe(true);
  });

  test('runAnalysisPipeline executes all 6 stages in order and rejects invalid stage input', async () => {
    const stages: string[] = [];
    const res = await runAnalysisPipeline({
      sourceId: 'src-1',
      text: sampleText,
      vagueTermFilter: 'ecommerce',
      onStage: (s) => {
        stages.push(s);
      },
      llmExtractor: async () => ({ extraction: null, warning: 'local mode' }),
    });

    expect(stages).toEqual([
      'segment',
      'extract',
      'verify',
      'map_slots',
      'detect_conflicts',
      'draft_questions',
    ]);
    expect(res.segments.length).toBe(3);
    expect(res.draftQuestions.questions.length).toBeGreaterThan(0);

    await expect(
      runAnalysisPipeline({ sourceId: 'src-1', text: '' })
    ).rejects.toThrow();
  });
});
