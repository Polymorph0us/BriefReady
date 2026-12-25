import { PgBoss } from 'pg-boss';
import { and, eq, ne } from 'drizzle-orm';
import pino from 'pino';
import {
  AnalysisJobPayload,
  AnalysisJobPayloadSchema,
  canTransitionJobState,
  JobState,
  PipelineStage,
} from '@briefready/contracts';
import { PIPELINE_VERSIONS, PipelineRunResult, runAnalysisPipeline } from '@briefready/core';
import { DbClient, withOrgTx } from '../../api/src/db/client';
import {
  analysisJobs,
  analysisRuns,
  claims,
  evidence,
  segments,
  sources,
} from '../../api/src/db/schema';
import { DEFAULT_CATALOGUE_VERSION_ID } from '../../api/src/db/seed';

export const ANALYSIS_QUEUE = 'brief-analysis';
export const ANALYSIS_DLQ = 'brief-analysis-dlq';

export const workerLogger = pino({
  level: process.env.LOG_LEVEL || 'info',
  redact: { paths: ['*.rawText', '*.text', '*.quote'], censor: '[REDACTED]' },
});

export interface WorkerQueueOptions {
  retryLimit?: number;
  retryDelay?: number;
  retryBackoff?: boolean;
  expireInSeconds?: number;
  pollingIntervalSeconds?: number;
}

export async function ensureAnalysisQueues(
  boss: PgBoss,
  opts: WorkerQueueOptions = {}
): Promise<void> {
  await boss.createQueue(ANALYSIS_DLQ, {
    retentionSeconds: 7 * 24 * 60 * 60,
  });
  const queuePolicy = {
    deadLetter: ANALYSIS_DLQ,
    retryLimit: opts.retryLimit ?? 2,
    retryDelay: opts.retryDelay ?? 1,
    retryBackoff: opts.retryBackoff ?? true,
    expireInSeconds: opts.expireInSeconds ?? 120,
  };
  await boss.createQueue(ANALYSIS_QUEUE, queuePolicy);
  await boss.updateQueue(ANALYSIS_QUEUE, queuePolicy);
}

export async function enqueueAnalysisJob(params: {
  boss: PgBoss;
  db: DbClient;
  payload: AnalysisJobPayload;
}): Promise<{ jobId: string; deduplicated: boolean }> {
  const parsed = AnalysisJobPayloadSchema.parse(params.payload);

  const insertResult = await withOrgTx(params.db, parsed.orgId, async (tx) => {
    const existing = await tx
      .select()
      .from(analysisJobs)
      .where(
        and(
          eq(analysisJobs.sourceId, parsed.sourceId),
          eq(analysisJobs.pipelineVersion, parsed.pipelineVersion),
          ne(analysisJobs.state, 'CANCELLED')
        )
      )
      .limit(1);

    if (existing[0]) {
      return { jobId: existing[0].id, deduplicated: true };
    }

    const [created] = await tx
      .insert(analysisJobs)
      .values({
        id: parsed.jobId,
        orgId: parsed.orgId,
        projectId: parsed.projectId,
        sourceId: parsed.sourceId,
        pipelineVersion: parsed.pipelineVersion,
        jobType: parsed.jobType,
        state: 'QUEUED',
        attempt: 0,
        maxAttempts: 3,
        idempotencyKey: parsed.idempotencyKey,
      })
      .onConflictDoNothing()
      .returning();

    if (!created) {
      const fallback = await tx
        .select()
        .from(analysisJobs)
        .where(
          and(
            eq(analysisJobs.sourceId, parsed.sourceId),
            eq(analysisJobs.pipelineVersion, parsed.pipelineVersion),
            ne(analysisJobs.state, 'CANCELLED')
          )
        )
        .limit(1);
      return { jobId: fallback[0]?.id ?? parsed.jobId, deduplicated: true };
    }

    return { jobId: created.id, deduplicated: false };
  });

  if (insertResult.deduplicated) {
    return insertResult;
  }

  const pgbossJobId = await params.boss.send(ANALYSIS_QUEUE, parsed, {
    singletonKey: `${parsed.sourceId}:${parsed.pipelineVersion}`,
  });

  if (pgbossJobId) {
    await withOrgTx(params.db, parsed.orgId, async (tx) => {
      await tx
        .update(analysisJobs)
        .set({ pgbossJobId })
        .where(eq(analysisJobs.id, insertResult.jobId));
    });
  }

  return insertResult;
}

export type RunAnalysisFn = (params: {
  sourceText: string;
  templateHint?: string;
  vagueTermFilter: 'auto' | 'ecommerce' | 'saas' | 'marketing';
  payload: AnalysisJobPayload;
  onStage?: (stage: PipelineStage) => Promise<void>;
}) => Promise<{
  pipelineResult: PipelineRunResult;
  mode: 'hybrid' | 'local';
  provider: string | null;
  model: string | null;
  tokensUsed: number;
}>;

const defaultRunAnalysis: RunAnalysisFn = async ({
  sourceText,
  templateHint,
  vagueTermFilter,
  payload,
  onStage,
}) => {
  const pipelineResult = await runAnalysisPipeline({
    sourceId: payload.sourceId,
    text: sourceText,
    templateHint,
    vagueTermFilter,
    onStage,
    log: (stage, meta) => workerLogger.info({ jobId: payload.jobId, stage, ...meta }, 'Stage completed'),
  });
  return {
    pipelineResult,
    mode: pipelineResult.extract.mode,
    provider: pipelineResult.extract.provider ?? null,
    model: pipelineResult.extract.model ?? null,
    tokensUsed: pipelineResult.extract.tokensUsed,
  };
};

export async function processQueuedJob(params: {
  db: DbClient;
  payload: AnalysisJobPayload;
  runAnalysis?: RunAnalysisFn;
}): Promise<{ status: 'completed' | 'skipped' }> {
  const parsed = AnalysisJobPayloadSchema.parse(params.payload);
  const runAnalysis = params.runAnalysis ?? defaultRunAnalysis;

  const claimResult = await withOrgTx(params.db, parsed.orgId, async (tx) => {
    const rows = await tx
      .select()
      .from(analysisJobs)
      .where(eq(analysisJobs.id, parsed.jobId))
      .limit(1);
    const job = rows[0];
    if (!job) {
      throw new Error(`Job ${parsed.jobId} not found.`);
    }

    const currentState = job.state as JobState;
    if (currentState === 'COMPLETED' || currentState === 'CANCELLED' || currentState === 'DEAD_LETTER') {
      return { skip: true as const, attempt: job.attempt, maxAttempts: job.maxAttempts };
    }

    if (currentState !== 'RUNNING' && !canTransitionJobState(currentState, 'RUNNING')) {
      return { skip: true as const, attempt: job.attempt, maxAttempts: job.maxAttempts };
    }

    const nextAttempt = job.attempt + 1;
    await tx
      .update(analysisJobs)
      .set({
        state: 'RUNNING',
        attempt: nextAttempt,
        startedAt: job.startedAt ?? new Date(),
        updatedAt: new Date(),
      })
      .where(eq(analysisJobs.id, parsed.jobId));

    const srcRows = await tx
      .select()
      .from(sources)
      .where(eq(sources.id, parsed.sourceId))
      .limit(1);

    return {
      skip: false as const,
      attempt: nextAttempt,
      maxAttempts: job.maxAttempts,
      source: srcRows[0],
    };
  });

  if (claimResult.skip) {
    return { status: 'skipped' };
  }
  if (!claimResult.source) {
    throw new Error(`Source ${parsed.sourceId} not found for job ${parsed.jobId}.`);
  }

  const startedAt = Date.now();
  try {
    const { pipelineResult, mode, provider, model, tokensUsed } = await runAnalysis({
      sourceText: claimResult.source.text,
      templateHint: parsed.inputRefs.templateHint,
      vagueTermFilter: parsed.inputRefs.vagueTermFilter,
      payload: parsed,
      onStage: async (stage) => {
        await withOrgTx(params.db, parsed.orgId, async (tx) => {
          await tx
            .update(analysisJobs)
            .set({ currentStage: stage, updatedAt: new Date() })
            .where(eq(analysisJobs.id, parsed.jobId));
        });
      },
    });
    const latencyMs = Date.now() - startedAt;

    await withOrgTx(params.db, parsed.orgId, async (tx) => {
      const latest = await tx
        .select()
        .from(analysisJobs)
        .where(eq(analysisJobs.id, parsed.jobId))
        .limit(1);
      if (!latest[0] || latest[0].state === 'CANCELLED' || latest[0].runId) {
        return;
      }

      for (const seg of pipelineResult.segments) {
        await tx.insert(segments).values({
          orgId: parsed.orgId,
          sourceId: parsed.sourceId,
          startOffset: seg.start,
          endOffset: seg.end,
          text: seg.text,
        });
      }

      const [run] = await tx
        .insert(analysisRuns)
        .values({
          orgId: parsed.orgId,
          projectId: parsed.projectId,
          sourceId: parsed.sourceId,
          catalogueVersionId: parsed.inputRefs.catalogueVersionId || DEFAULT_CATALOGUE_VERSION_ID,
          mode,
          provider,
          model,
          promptVersion: PIPELINE_VERSIONS.promptVersion,
          outputSchemaVersion: PIPELINE_VERSIONS.outputSchemaVersion,
          rulesVersion: PIPELINE_VERSIONS.rulesVersion,
          tokensUsed,
          latencyMs,
        })
        .returning();

      const allClaims = [
        ...pipelineResult.mapSlots.mappedClaims,
        ...pipelineResult.detectConflicts.conflicts,
      ];

      for (const item of allClaims) {
        const [claimRow] = await tx
          .insert(claims)
          .values({
            orgId: parsed.orgId,
            projectId: parsed.projectId,
            runId: run.id,
            slotId: item.slotId,
            title: item.title,
            category: item.category,
            state: item.state,
            provenance: 'request',
          })
          .returning();

        if (
          item.quote &&
          item.quoteStart !== undefined &&
          item.quoteEnd !== undefined &&
          item.quoteEnd > item.quoteStart
        ) {
          await tx.insert(evidence).values({
            orgId: parsed.orgId,
            claimId: claimRow.id,
            sourceId: parsed.sourceId,
            quote: item.quote,
            quoteStart: item.quoteStart,
            quoteEnd: item.quoteEnd,
          });
        }
      }

      await tx
        .update(analysisJobs)
        .set({
          state: 'COMPLETED',
          currentStage: 'draft_questions',
          runId: run.id,
          errorCode: null,
          errorMessage: null,
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(analysisJobs.id, parsed.jobId));
    });

    workerLogger.info(
      { jobId: parsed.jobId, sourceId: parsed.sourceId, latencyMs },
      'Completed durable analysis job'
    );
    return { status: 'completed' };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown worker error';
    const nextState: JobState =
      claimResult.attempt >= claimResult.maxAttempts ? 'FAILED' : 'RETRYING';

    await withOrgTx(params.db, parsed.orgId, async (tx) => {
      await tx
        .update(analysisJobs)
        .set({
          state: nextState,
          errorCode: 'WORKER_EXECUTION_ERROR',
          errorMessage: message.slice(0, 500),
          updatedAt: new Date(),
        })
        .where(eq(analysisJobs.id, parsed.jobId));
    });

    workerLogger.warn(
      { jobId: parsed.jobId, attempt: claimResult.attempt, nextState },
      'Analysis job execution failed'
    );
    throw err;
  }
}

export async function startAnalysisWorker(params: {
  databaseUrl: string;
  db: DbClient;
  queueOptions?: WorkerQueueOptions;
  runAnalysis?: RunAnalysisFn;
}): Promise<{ boss: PgBoss; stop: () => Promise<void> }> {
  const boss = new PgBoss(params.databaseUrl);
  boss.on('error', (err) => {
    workerLogger.error({ err }, 'pg-boss error');
  });

  await boss.start();
  await ensureAnalysisQueues(boss, params.queueOptions);

  const pollInterval = params.queueOptions?.pollingIntervalSeconds ?? 1;

  await boss.work<AnalysisJobPayload>(
    ANALYSIS_QUEUE,
    { pollingIntervalSeconds: pollInterval },
    async (jobs) => {
      for (const job of jobs) {
        await processQueuedJob({
          db: params.db,
          payload: job.data,
          runAnalysis: params.runAnalysis,
        });
      }
    }
  );

  await boss.work<AnalysisJobPayload>(
    ANALYSIS_DLQ,
    { pollingIntervalSeconds: pollInterval },
    async (jobs) => {
      for (const job of jobs) {
        const parsed = AnalysisJobPayloadSchema.safeParse(job.data);
        if (!parsed.success) continue;
        await withOrgTx(params.db, parsed.data.orgId, async (tx) => {
          await tx
            .update(analysisJobs)
            .set({
              state: 'DEAD_LETTER',
              errorCode: 'RETRIES_EXHAUSTED',
              updatedAt: new Date(),
            })
            .where(eq(analysisJobs.id, parsed.data.jobId));
        });
        workerLogger.error(
          { jobId: parsed.data.jobId },
          'Moved exhausted job to DEAD_LETTER'
        );
      }
    }
  );

  return {
    boss,
    stop: async () => {
      await boss.stop({ graceful: true, timeout: 10_000 });
    },
  };
}
