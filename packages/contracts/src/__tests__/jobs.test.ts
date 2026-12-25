import {
  AnalysisJobPayloadSchema,
  canTransitionJobState,
  JobStateSchema,
  PIPELINE_VERSION_V1,
} from '../jobs';

describe('Phase 3 job state transitions and payload contracts', () => {
  test('allows valid job state transitions and rejects invalid ones', () => {
    expect(canTransitionJobState('QUEUED', 'RUNNING')).toBe(true);
    expect(canTransitionJobState('QUEUED', 'CANCELLED')).toBe(true);
    expect(canTransitionJobState('RUNNING', 'COMPLETED')).toBe(true);
    expect(canTransitionJobState('RUNNING', 'RETRYING')).toBe(true);
    expect(canTransitionJobState('RETRYING', 'DEAD_LETTER')).toBe(true);

    expect(canTransitionJobState('COMPLETED', 'RUNNING')).toBe(false);
    expect(canTransitionJobState('DEAD_LETTER', 'QUEUED')).toBe(false);
    expect(canTransitionJobState('CANCELLED', 'RUNNING')).toBe(false);
    expect(canTransitionJobState('QUEUED', 'COMPLETED')).toBe(false);
    expect(JobStateSchema.options).toEqual([
      'QUEUED',
      'RUNNING',
      'COMPLETED',
      'FAILED',
      'RETRYING',
      'DEAD_LETTER',
      'CANCELLED',
    ]);
  });

  test('validates AnalysisJobPayloadSchema without duplicating raw text', () => {
    const payload = AnalysisJobPayloadSchema.parse({
      jobId: '11111111-1111-4111-8111-111111111111',
      orgId: '22222222-2222-4222-8222-222222222222',
      projectId: '33333333-3333-4333-8333-333333333333',
      sourceId: '44444444-4444-4444-8444-444444444444',
      pipelineVersion: PIPELINE_VERSION_V1,
      jobType: 'analyze_source',
      inputRefs: {
        catalogueVersionId: 'web-ecom-default-v1',
        vagueTermFilter: 'ecommerce',
      },
      createdAt: new Date().toISOString(),
      idempotencyKey: 'idem-123',
    });

    expect(payload.pipelineVersion).toBe(PIPELINE_VERSION_V1);
    expect(payload.sourceId).toBe('44444444-4444-4444-8444-444444444444');
  });
});
