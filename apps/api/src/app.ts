import Fastify, { FastifyReply, FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { and, desc, eq, lt, ne } from 'drizzle-orm';
import { PgBoss } from 'pg-boss';
import { z } from 'zod';
import {
  AuthUser,
  AuthUserSchema,
  canTransitionJobState,
  CreateProjectRequestSchema,
  CreateSourceRequestSchema,
  JobProgressEventSchema,
  JobState,
  LoginRequestSchema,
  PaginationQuerySchema,
  PIPELINE_VERSION_V1,
  PipelineStage,
  ProjectDto,
  ProjectDtoSchema,
  RegisterRequestSchema,
  Role,
  SourceDto,
  SourceDtoSchema,
  UpdateProjectRequestSchema,
  paginatedResponseSchema,
} from '@briefready/contracts';
import { extractWithLLM, mergeAndVerifyBrief } from '@briefready/core';
import {
  generateCsrfToken,
  generateSessionToken,
  hashPassword,
  hasRequiredRole,
  SESSION_COOKIE_NAME,
  verifyPassword,
} from './auth';
import { DbClient, withOrgTx } from './db/client';
import {
  analysisJobs,
  analysisRuns,
  claims,
  evidence,
  idempotencyKeys,
  memberships,
  organisations,
  projects,
  sessions,
  sources,
  users,
} from './db/schema';
import { DEFAULT_CATALOGUE_VERSION_ID } from './db/seed';
import { registerPhase4Routes } from './phase4Routes';
import { registerPhase5Routes } from './phase5Routes';
import { registerPhase6Routes } from './phase6Routes';
import { logger, tracer } from './telemetry';

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUser;
    csrfToken?: string;
    sessionId?: string;
  }
}

class AppError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    public details?: unknown
  ) {
    super(message);
  }
}

function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(JSON.stringify({ createdAt: createdAt.toISOString(), id })).toString('base64url');
}

function decodeCursor(cursor?: string): { createdAt: Date; id: string } | null {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      createdAt?: string;
      id?: string;
    };
    if (!parsed.createdAt || !parsed.id) return null;
    const date = new Date(parsed.createdAt);
    if (Number.isNaN(date.getTime())) return null;
    return { createdAt: date, id: parsed.id };
  } catch {
    return null;
  }
}

export async function buildApiApp(deps: { db: DbClient; boss?: PgBoss }) {
  const { db, boss } = deps;

  const app = Fastify({
    loggerInstance: logger as never,
    genReqId: () => crypto.randomUUID(),
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(cors, {
    origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
    credentials: true,
  });
  await app.register(cookie);

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'BriefReady API v1',
        version: '1.0.0',
        description: 'Authenticated, tenant-isolated client brief verification API',
      },
    },
    transform: jsonSchemaTransform,
  });

  await app.register(swaggerUi, {
    routePrefix: '/docs',
  });

  app.get('/openapi.json', async () => app.swagger());

  // OpenTelemetry request span hook
  app.addHook('onRequest', async (req) => {
    await tracer.startActiveSpan(`${req.method} ${req.url}`, async (span) => {
      span.setAttribute('http.method', req.method);
      span.setAttribute('http.target', req.url);
      span.end();
    });
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({
        error: {
          code: err.code,
          message: err.message,
          requestId: req.id,
          details: err.details,
        },
      });
    }
    const fastifyErr = err as { validation?: unknown; statusCode?: number; message?: string };
    if (fastifyErr.validation) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: fastifyErr.message || 'Invalid request.',
          requestId: req.id,
          details: fastifyErr.validation,
        },
      });
    }
    req.log.error({ err }, 'Unhandled API error');
    return reply.status(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error.',
        requestId: req.id,
      },
    });
  });

  async function authenticate(req: FastifyRequest, reply: FastifyReply, requireCsrf = true) {
    const token = req.cookies[SESSION_COOKIE_NAME];
    if (!token) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication required.');
    }

    const rows = await db
      .select({
        sessionId: sessions.id,
        csrfToken: sessions.csrfToken,
        expiresAt: sessions.expiresAt,
        userId: users.id,
        email: users.email,
        name: users.name,
        orgId: organisations.id,
        orgName: organisations.name,
        role: memberships.role,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .innerJoin(organisations, eq(sessions.orgId, organisations.id))
      .innerJoin(
        memberships,
        and(eq(memberships.orgId, sessions.orgId), eq(memberships.userId, sessions.userId))
      )
      .where(eq(sessions.id, token))
      .limit(1);

    const row = rows[0];
    if (!row || row.expiresAt.getTime() <= Date.now()) {
      reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
      throw new AppError(401, 'SESSION_EXPIRED', 'Session is invalid or expired.');
    }

    if (requireCsrf && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const headerCsrf = req.headers['x-csrf-token'];
      if (typeof headerCsrf !== 'string' || headerCsrf !== row.csrfToken) {
        throw new AppError(403, 'CSRF_INVALID', 'Missing or invalid CSRF token.');
      }
    }

    req.authUser = {
      id: row.userId,
      email: row.email,
      name: row.name,
      orgId: row.orgId,
      orgName: row.orgName,
      role: row.role as Role,
    };
    req.csrfToken = row.csrfToken;
    req.sessionId = row.sessionId;
  }

  app.get('/health', async () => ({ ok: true }));

  // 2.8 Auth routes
  app.post(
    '/v1/auth/register',
    {
      schema: {
        body: RegisterRequestSchema,
        response: {
          201: z.object({ user: AuthUserSchema, csrfToken: z.string() }),
        },
      },
    },
    async (req, reply) => {
      const { email, password, name, orgName } = req.body;
      const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
      if (existing.length > 0) {
        throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
      }

      const [org] = await db.insert(organisations).values({ name: orgName }).returning();
      const [user] = await db
        .insert(users)
        .values({ email, name, passwordHash: hashPassword(password) })
        .returning();

      await db.insert(memberships).values({
        orgId: org.id,
        userId: user.id,
        role: 'owner',
      });

      const sessionId = generateSessionToken();
      const csrfToken = generateCsrfToken();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      await db.insert(sessions).values({
        id: sessionId,
        userId: user.id,
        orgId: org.id,
        csrfToken,
        expiresAt,
      });

      reply.setCookie(SESSION_COOKIE_NAME, sessionId, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        expires: expiresAt,
      });

      return reply.status(201).send({
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          orgId: org.id,
          orgName: org.name,
          role: 'owner',
        },
        csrfToken,
      });
    }
  );

  app.post(
    '/v1/auth/login',
    {
      schema: {
        body: LoginRequestSchema,
        response: {
          200: z.object({ user: AuthUserSchema, csrfToken: z.string() }),
        },
      },
    },
    async (req, reply) => {
      const { email, password } = req.body;
      const rows = await db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          passwordHash: users.passwordHash,
          orgId: organisations.id,
          orgName: organisations.name,
          role: memberships.role,
        })
        .from(users)
        .innerJoin(memberships, eq(memberships.userId, users.id))
        .innerJoin(organisations, eq(organisations.id, memberships.orgId))
        .where(eq(users.email, email))
        .limit(1);

      const user = rows[0];
      if (!user || !verifyPassword(password, user.passwordHash)) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
      }

      const sessionId = generateSessionToken();
      const csrfToken = generateCsrfToken();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      await db.insert(sessions).values({
        id: sessionId,
        userId: user.id,
        orgId: user.orgId,
        csrfToken,
        expiresAt,
      });

      reply.setCookie(SESSION_COOKIE_NAME, sessionId, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        expires: expiresAt,
      });

      return reply.status(200).send({
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          orgId: user.orgId,
          orgName: user.orgName,
          role: user.role as Role,
        },
        csrfToken,
      });
    }
  );

  app.post('/v1/auth/logout', async (req, reply) => {
    await authenticate(req, reply, true);
    if (req.sessionId) {
      await db.delete(sessions).where(eq(sessions.id, req.sessionId));
    }
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return { ok: true };
  });

  app.get('/v1/auth/me', async (req, reply) => {
    await authenticate(req, reply, false);
    return { user: req.authUser!, csrfToken: req.csrfToken! };
  });

  // 2.3 & 2.9 Projects (cursor-paginated, RLS-isolated)
  app.get(
    '/v1/projects',
    {
      schema: {
        querystring: PaginationQuerySchema,
        response: {
          200: paginatedResponseSchema(ProjectDtoSchema),
        },
      },
    },
    async (req, reply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      const { cursor, limit } = req.query;
      const decoded = decodeCursor(cursor);

      const rows = await withOrgTx(db, user.orgId, async (tx) => {
        const query = tx
          .select()
          .from(projects)
          .where(decoded ? lt(projects.createdAt, decoded.createdAt) : undefined)
          .orderBy(desc(projects.createdAt))
          .limit(limit + 1);
        return query;
      });

      const hasMore = rows.length > limit;
      const slice = hasMore ? rows.slice(0, limit) : rows;
      const last = slice[slice.length - 1];

      return {
        items: slice.map((p) => ({
          id: p.id,
          orgId: p.orgId,
          name: p.name,
          description: p.description,
          templateHint: p.templateHint as 'auto' | 'ecommerce' | 'saas' | 'marketing',
          version: p.version,
          createdAt: p.createdAt.toISOString(),
          updatedAt: p.updatedAt.toISOString(),
        })),
        nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : null,
      };
    }
  );

  app.post(
    '/v1/projects',
    {
      schema: {
        body: CreateProjectRequestSchema,
        response: {
          201: ProjectDtoSchema,
        },
      },
    },
    async (req, reply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasRequiredRole(user.role, ['owner', 'admin', 'member'])) {
        throw new AppError(403, 'FORBIDDEN', 'Insufficient role to create projects.');
      }

      const idempKey = req.headers['idempotency-key'];
      const keyStr = typeof idempKey === 'string' && idempKey.trim() ? idempKey.trim() : null;

      const result = await withOrgTx(db, user.orgId, async (tx) => {
        if (keyStr) {
          const existing = await tx
            .select()
            .from(idempotencyKeys)
            .where(
              and(
                eq(idempotencyKeys.orgId, user.orgId),
                eq(idempotencyKeys.key, keyStr),
                eq(idempotencyKeys.method, 'POST'),
                eq(idempotencyKeys.path, '/v1/projects')
              )
            )
            .limit(1);
          if (existing[0]) {
            return {
              statusCode: existing[0].statusCode as 201,
              body: existing[0].responseBody as ProjectDto,
            };
          }
        }

        const [created] = await tx
          .insert(projects)
          .values({
            orgId: user.orgId,
            name: req.body.name,
            description: req.body.description ?? null,
            templateHint: req.body.templateHint,
          })
          .returning();

        const dto = {
          id: created.id,
          orgId: created.orgId,
          name: created.name,
          description: created.description,
          templateHint: created.templateHint as 'auto' | 'ecommerce' | 'saas' | 'marketing',
          version: created.version,
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
        };

        if (keyStr) {
          await tx.insert(idempotencyKeys).values({
            orgId: user.orgId,
            key: keyStr,
            method: 'POST',
            path: '/v1/projects',
            statusCode: 201,
            responseBody: dto,
          });
        }

        return { statusCode: 201 as const, body: dto };
      });

      reply.header('ETag', String(result.body.version));
      return reply.status(result.statusCode).send(result.body);
    }
  );

  // 2.10 Optimistic concurrency via If-Match
  app.patch(
    '/v1/projects/:id',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: UpdateProjectRequestSchema,
        response: {
          200: ProjectDtoSchema,
        },
      },
    },
    async (req, reply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasRequiredRole(user.role, ['owner', 'admin', 'member'])) {
        throw new AppError(403, 'FORBIDDEN', 'Insufficient role to update projects.');
      }

      const ifMatch = req.headers['if-match'];
      const expectedVersion = typeof ifMatch === 'string' ? Number(ifMatch.replace(/"/g, '')) : NaN;
      if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
        throw new AppError(428, 'PRECONDITION_REQUIRED', 'If-Match version header is required.');
      }

      const updated = await withOrgTx(db, user.orgId, async (tx) => {
        const existing = await tx
          .select()
          .from(projects)
          .where(eq(projects.id, req.params.id))
          .limit(1);
        if (!existing[0]) {
          throw new AppError(404, 'NOT_FOUND', 'Project not found.');
        }

        const rows = await tx
          .update(projects)
          .set({
            name: req.body.name ?? existing[0].name,
            description:
              req.body.description !== undefined ? req.body.description : existing[0].description,
            templateHint: req.body.templateHint ?? existing[0].templateHint,
            version: existing[0].version + 1,
            updatedAt: new Date(),
          })
          .where(and(eq(projects.id, req.params.id), eq(projects.version, expectedVersion)))
          .returning();

        if (!rows[0]) {
          throw new AppError(412, 'VERSION_CONFLICT', 'Project version mismatch; refresh and retry.');
        }
        return rows[0];
      });

      reply.header('ETag', String(updated.version));
      return {
        id: updated.id,
        orgId: updated.orgId,
        name: updated.name,
        description: updated.description,
        templateHint: updated.templateHint as 'auto' | 'ecommerce' | 'saas' | 'marketing',
        version: updated.version,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      };
    }
  );

  // 2.5 & 2.7 Sources + Analysis Runs + Claims/Evidence persistence
  app.get(
    '/v1/projects/:id/sources',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        querystring: PaginationQuerySchema,
        response: {
          200: paginatedResponseSchema(SourceDtoSchema),
        },
      },
    },
    async (req, reply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      const { cursor, limit } = req.query;
      const decoded = decodeCursor(cursor);

      const rows = await withOrgTx(db, user.orgId, async (tx) => {
        return tx
          .select()
          .from(sources)
          .where(
            decoded
              ? and(eq(sources.projectId, req.params.id), lt(sources.createdAt, decoded.createdAt))
              : eq(sources.projectId, req.params.id)
          )
          .orderBy(desc(sources.createdAt))
          .limit(limit + 1);
      });

      const hasMore = rows.length > limit;
      const slice = hasMore ? rows.slice(0, limit) : rows;
      const last = slice[slice.length - 1];

      return {
        items: slice.map((s) => ({
          id: s.id,
          projectId: s.projectId,
          orgId: s.orgId,
          provenance: s.provenance as 'request' | 'client_reply' | 'user_note',
          text: s.text,
          author: s.author,
          createdAt: s.createdAt.toISOString(),
        })),
        nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : null,
      };
    }
  );

  app.post(
    '/v1/projects/:id/sources',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: CreateSourceRequestSchema,
        response: {
          201: SourceDtoSchema,
        },
      },
    },
    async (req, reply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasRequiredRole(user.role, ['owner', 'admin', 'member'])) {
        throw new AppError(403, 'FORBIDDEN', 'Insufficient role to add sources.');
      }

      const idempKey = req.headers['idempotency-key'];
      const keyStr = typeof idempKey === 'string' && idempKey.trim() ? idempKey.trim() : null;
      const pathKey = `/v1/projects/${req.params.id}/sources`;

      const result = await withOrgTx(db, user.orgId, async (tx) => {
        if (keyStr) {
          const existing = await tx
            .select()
            .from(idempotencyKeys)
            .where(
              and(
                eq(idempotencyKeys.orgId, user.orgId),
                eq(idempotencyKeys.key, keyStr),
                eq(idempotencyKeys.method, 'POST'),
                eq(idempotencyKeys.path, pathKey)
              )
            )
            .limit(1);
          if (existing[0]) {
            return {
              statusCode: existing[0].statusCode as 201,
              body: existing[0].responseBody as SourceDto,
            };
          }
        }

        const proj = await tx
          .select()
          .from(projects)
          .where(eq(projects.id, req.params.id))
          .limit(1);
        if (!proj[0]) {
          throw new AppError(404, 'NOT_FOUND', 'Project not found.');
        }

        const [createdSource] = await tx
          .insert(sources)
          .values({
            orgId: user.orgId,
            projectId: proj[0].id,
            provenance: req.body.provenance,
            text: req.body.text,
            author: req.body.author ?? null,
          })
          .returning();

        let runId: string | null = null;
        let jobId: string | null = null;
        if (req.body.analyze && boss) {
          const newJobId = crypto.randomUUID();
          const [jobRow] = await tx
            .insert(analysisJobs)
            .values({
              id: newJobId,
              orgId: user.orgId,
              projectId: proj[0].id,
              sourceId: createdSource.id,
              pipelineVersion: PIPELINE_VERSION_V1,
              jobType: 'analyze_source',
              state: 'QUEUED',
              attempt: 0,
              maxAttempts: 3,
              idempotencyKey: keyStr ?? `${createdSource.id}:${PIPELINE_VERSION_V1}`,
            })
            .onConflictDoNothing()
            .returning();
          jobId = jobRow?.id ?? newJobId;
        } else if (req.body.analyze) {
          const startedAt = Date.now();
          const llmResult = await extractWithLLM(
            req.body.text,
            proj[0].templateHint as 'auto' | 'ecommerce' | 'saas' | 'marketing'
          );
          const brief = mergeAndVerifyBrief({
            rawText: req.body.text,
            templateHint: proj[0].templateHint,
            llmExtraction: llmResult.extraction,
            warnings: llmResult.warning ? [llmResult.warning] : [],
          });
          const latencyMs = Date.now() - startedAt;

          const [run] = await tx
            .insert(analysisRuns)
            .values({
              orgId: user.orgId,
              projectId: proj[0].id,
              sourceId: createdSource.id,
              catalogueVersionId: DEFAULT_CATALOGUE_VERSION_ID,
              mode: brief.mode,
              model: brief.mode === 'hybrid' ? process.env.LLM_MODEL || 'openai/gpt-oss-20b' : null,
              promptVersion: 'p2-v1',
              rulesVersion: 'r2-v1',
              tokensUsed: 0,
              latencyMs,
            })
            .returning();
          runId = run.id;

          for (const item of brief.items) {
            const stateMap = {
              confirmed: 'Confirmed',
              unclear: 'Unclear',
              missing: 'Missing',
            } as const;
            const [claimRow] = await tx
              .insert(claims)
              .values({
                orgId: user.orgId,
                projectId: proj[0].id,
                runId: run.id,
                slotId: item.id,
                title: item.title,
                category: item.category,
                state: stateMap[item.status],
                provenance: item.provenance ?? req.body.provenance,
              })
              .returning();

            if (item.quote && item.quoteStart !== undefined && item.quoteEnd !== undefined && item.quoteEnd > item.quoteStart) {
              await tx.insert(evidence).values({
                orgId: user.orgId,
                claimId: claimRow.id,
                sourceId: createdSource.id,
                quote: item.quote,
                quoteStart: item.quoteStart,
                quoteEnd: item.quoteEnd,
              });
            }
          }
        }

        const dto = {
          id: createdSource.id,
          projectId: createdSource.projectId,
          orgId: createdSource.orgId,
          provenance: createdSource.provenance as 'request' | 'client_reply' | 'user_note',
          text: createdSource.text,
          author: createdSource.author,
          createdAt: createdSource.createdAt.toISOString(),
          runId,
          jobId,
        };

        if (keyStr) {
          await tx.insert(idempotencyKeys).values({
            orgId: user.orgId,
            key: keyStr,
            method: 'POST',
            path: pathKey,
            statusCode: 201,
            responseBody: dto,
          });
        }

        return { statusCode: 201 as const, body: dto, templateHint: proj[0].templateHint };
      });

      if (boss && result.body.jobId) {
        const pgbossId = await boss.send(
          'brief-analysis',
          {
            jobId: result.body.jobId,
            orgId: user.orgId,
            projectId: req.params.id,
            sourceId: result.body.id,
            pipelineVersion: PIPELINE_VERSION_V1,
            jobType: 'analyze_source',
            inputRefs: {
              catalogueVersionId: DEFAULT_CATALOGUE_VERSION_ID,
              templateHint: result.templateHint,
              vagueTermFilter: result.templateHint,
            },
            createdAt: new Date().toISOString(),
            metadata: { requestId: req.id },
            idempotencyKey: `${result.body.id}:${PIPELINE_VERSION_V1}`,
          },
          { singletonKey: `${result.body.id}:${PIPELINE_VERSION_V1}` }
        );
        if (pgbossId) {
          await withOrgTx(db, user.orgId, async (tx) => {
            await tx
              .update(analysisJobs)
              .set({ pgbossJobId: pgbossId })
              .where(eq(analysisJobs.id, result.body.jobId!));
          });
        }
      }

      return reply.status(result.statusCode).send(result.body);
    }
  );

  // 3.10 Authenticated job status, results, cancel, and SSE stream
  app.get(
    '/v1/jobs/:id',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        response: { 200: JobProgressEventSchema },
      },
    },
    async (req, reply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      const job = await withOrgTx(db, user.orgId, async (tx) => {
        const rows = await tx
          .select()
          .from(analysisJobs)
          .where(eq(analysisJobs.id, req.params.id))
          .limit(1);
        return rows[0];
      });
      if (!job) {
        throw new AppError(404, 'NOT_FOUND', 'Job not found.');
      }
      return {
        jobId: job.id,
        state: job.state as JobState,
        currentStage: (job.currentStage as PipelineStage | null) ?? null,
        attempt: job.attempt,
        maxAttempts: job.maxAttempts,
        runId: job.runId,
        errorMessage: job.errorMessage,
        updatedAt: job.updatedAt.toISOString(),
      };
    }
  );

  app.get(
    '/v1/jobs/:id/results',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (req, reply) => {
      await authenticate(req, reply, false);
      const user = req.authUser!;
      const data = await withOrgTx(db, user.orgId, async (tx) => {
        const jobRows = await tx
          .select()
          .from(analysisJobs)
          .where(eq(analysisJobs.id, req.params.id))
          .limit(1);
        const job = jobRows[0];
        if (!job) throw new AppError(404, 'NOT_FOUND', 'Job not found.');
        if (!job.runId) return { jobId: job.id, state: job.state, claims: [] };

        const claimRows = await tx.select().from(claims).where(eq(claims.runId, job.runId));
        const evRows = await tx.select().from(evidence).where(eq(evidence.sourceId, job.sourceId));
        const evByClaim = new Map<string, typeof evRows>();
        for (const ev of evRows) {
          const list = evByClaim.get(ev.claimId) ?? [];
          list.push(ev);
          evByClaim.set(ev.claimId, list);
        }
        return {
          jobId: job.id,
          state: job.state,
          runId: job.runId,
          claims: claimRows.map((c) => ({
            id: c.id,
            title: c.title,
            category: c.category,
            state: c.state,
            provenance: c.provenance,
            evidence: evByClaim.get(c.id) ?? [],
          })),
        };
      });
      return data;
    }
  );

  app.post(
    '/v1/jobs/:id/cancel',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (req, reply) => {
      await authenticate(req, reply, true);
      const user = req.authUser!;
      if (!hasRequiredRole(user.role, ['owner', 'admin', 'member'])) {
        throw new AppError(403, 'FORBIDDEN', 'Insufficient role to cancel jobs.');
      }

      const cancelled = await withOrgTx(db, user.orgId, async (tx) => {
        const rows = await tx
          .select()
          .from(analysisJobs)
          .where(eq(analysisJobs.id, req.params.id))
          .limit(1);
        const job = rows[0];
        if (!job) throw new AppError(404, 'NOT_FOUND', 'Job not found.');
        const current = job.state as JobState;
        if (!canTransitionJobState(current, 'CANCELLED')) {
          throw new AppError(409, 'INVALID_STATE', `Cannot cancel job in state ${current}.`);
        }
        const [updated] = await tx
          .update(analysisJobs)
          .set({ state: 'CANCELLED', updatedAt: new Date() })
          .where(and(eq(analysisJobs.id, job.id), ne(analysisJobs.state, 'COMPLETED')))
          .returning();
        return updated;
      });

      if (boss && cancelled?.pgbossJobId) {
        await boss.cancel('brief-analysis', cancelled.pgbossJobId).catch(() => {});
      }

      return { jobId: req.params.id, state: 'CANCELLED' };
    }
  );

  app.get('/v1/jobs/:id/events', async (req, reply) => {
    await authenticate(req, reply, false);
    const user = req.authUser!;
    const { id } = req.params as { id: string };

    const initial = await withOrgTx(db, user.orgId, async (tx) => {
      const rows = await tx.select().from(analysisJobs).where(eq(analysisJobs.id, id)).limit(1);
      return rows[0];
    });
    if (!initial) {
      throw new AppError(404, 'NOT_FOUND', 'Job not found.');
    }

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });

    let closed = false;
    req.raw.on('close', () => {
      closed = true;
    });

    const sendEvent = (row: typeof initial) => {
      const payload = JSON.stringify({
        jobId: row.id,
        state: row.state,
        currentStage: row.currentStage,
        attempt: row.attempt,
        maxAttempts: row.maxAttempts,
        runId: row.runId,
        errorMessage: row.errorMessage,
        updatedAt: row.updatedAt.toISOString(),
      });
      reply.raw.write(`data: ${payload}\n\n`);
    };

    sendEvent(initial);
    const terminal = new Set(['COMPLETED', 'DEAD_LETTER', 'CANCELLED', 'FAILED']);
    if (terminal.has(initial.state)) {
      reply.raw.end();
      return reply;
    }

    while (!closed) {
      await new Promise((r) => setTimeout(r, 400));
      if (closed) break;
      const latest = await withOrgTx(db, user.orgId, async (tx) => {
        const rows = await tx.select().from(analysisJobs).where(eq(analysisJobs.id, id)).limit(1);
        return rows[0];
      });
      if (!latest) break;
      sendEvent(latest);
      if (terminal.has(latest.state)) {
        break;
      }
    }

    reply.raw.end();
    return reply;
  });

  registerPhase4Routes({
    app,
    db,
    boss,
    authenticate,
    createError: (statusCode, code, message) => new AppError(statusCode, code, message),
  });

  registerPhase5Routes({
    app,
    db,
    authenticate,
    createError: (statusCode, code, message) => new AppError(statusCode, code, message),
  });

  registerPhase6Routes({
    app,
    db,
    authenticate,
    createError: (statusCode, code, message) => new AppError(statusCode, code, message),
  });

  return app;
}
