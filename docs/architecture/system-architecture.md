# BriefReady System Architecture

This document describes the **actual implemented architecture** of the BriefReady monorepo (`apps/web`, `apps/api`, `apps/worker`, `packages/contracts`, `packages/core`, `packages/evaluation`).

## High-Level Component Diagram

```mermaid
flowchart TD
    User["Internal User (Browser)"] --> Web["apps/web — Next.js 16.5.1 + React 19"]
    Client["External Client (Account-Free Link)"] --> Portal["/portal/[token] — Next.js Client Portal"]

    Web <-->|"TanStack Query + Zustand"| API["apps/api — Fastify 5.2.1 + Zod OpenAPI"]
    Portal -->|"Token-Hash Validated Requests"| API
    Web -->|"Anonymous Local Analysis (/api/analyze)"| NextRoute["Next.js Route Handler (/api/analyze)"]

    API -->|"withOrgTx (SET LOCAL app.current_org_id)"| PG[("PostgreSQL 16 (RLS Forced, briefready_app)")]
    API -->|"Enqueue Analysis Jobs"| Boss["pg-boss v12 Queue"]
    API -->|"Validated File Upload / Download"| Storage["LocalObjectStorage (.briefready-storage/)"]
    API -->|"Spawn Isolated Child Process"| Parser["documentParserWorker.cjs (stripped env, 128 MB, 5s timeout)"]

    Boss --> Worker["apps/worker — Pipeline & Outbox Workers"]
    Worker --> PG
    Worker -->|"Optional HTTP Dispatch"| Email["External Email Provider (env-configured)"]

    API --> Core["packages/core (Rules, State Machine, Phase 5/6 Logic)"]
    NextRoute --> Core
    Worker --> Core

    Core -->|"Optional (GROQ_API_KEY)"| LLM["Groq / OpenAI-Compatible Fallback Gateway"]
    API -->|"Optional Rate Limit / Budget"| Redis[("Redis 7 / Upstash REST")]
```

## Monorepo Workspaces

| Workspace | Responsibility | Key Entry Points |
| --- | --- | --- |
| `packages/contracts` | Shared Zod schemas & TypeScript DTOs (domain, jobs, Phase 4, Phase 5, Phase 6) | `packages/contracts/src/index.ts`, `phase5.ts`, `phase6.ts` |
| `packages/core` | Pure business logic (rules, vague terms, state machine, question planner, reply merge, Phase 5 hashing/RBAC/audit, Phase 6 server-only parser/storage/analytics) | `packages/core/src/index.ts`, `packages/core/src/phase6.ts` |
| `packages/evaluation` | Quality-gate and ablation evaluation harness | `packages/evaluation/src/` |
| `apps/api` | Fastify v5 REST + OpenAPI + SSE server, Drizzle ORM schema, SQL migrations `0001..0007` | `apps/api/src/app.ts`, `phase4Routes.ts`, `phase5Routes.ts`, `phase6Routes.ts` |
| `apps/worker` | Durable `pg-boss` v12 analysis pipeline worker + transactional outbox email worker | `apps/worker/src/worker.ts`, `outboxWorker.ts` |
| `apps/web` | Next.js 16.5.1 App Router UI (anonymous studio + authenticated workspace + client portal) | `apps/web/src/components/ProjectWorkspace.tsx`, `Phase5Panel.tsx`, `DocumentsPanel.tsx`, `AnalyticsPanel.tsx` |
