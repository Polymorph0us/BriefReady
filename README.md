# BriefReady

BriefReady is a tenant-isolated project-scoping, brief-auditing, and scope-control platform for freelancers and small teams. It converts unstructured client inquiries and uploaded PDF/DOCX documents into quote-verified claims, immutable baselines, version-bound client approvals, and traceable scope-change workflows under a **Zero Silent Assumptions** policy.

---

## Overview

Unstructured client messages ("make it fast", "maybe Stripe later", "expand delivery radius") cause scope creep, missed requirements, and disputed approvals. BriefReady enforces explicit provenance and deterministic verification:

- Every **Confirmed** claim must be backed by verbatim source text or verified document evidence.
- Ambiguous requirements generate structured clarification questions prioritized by blocking impact.
- Approved baselines are **immutable** and identified by a canonical **SHA-256 hash**.
- Incoming post-approval requests go through a human-reviewed **Change Inbox** (`IN_SCOPE`, `SCOPE_CHANGE`, `NEW_REQUEST`, `UNCLEAR`).

---

## Key Features (Implemented)

### Core Analysis & Clarification
- **Anonymous Local Studio & Dual-View Workspace:** Paste client text, inspect synchronized quote highlighting, edit claims with re-verification, and export briefs (`Markdown`, `JSON`, `Print/PDF`, `DOCX`).
- **Durable Background Pipeline (`pg-boss` v12):** Six independently testable stages (`segment` → `extract` → `verify` → `map_slots` → `detect_conflicts` → `draft_questions`) with retry/dead-letter handling and authenticated SSE/polling progress.
- **Thread Parsing & Question Planner:** Speaker role correction, typed/semantic conflict detection, max-7 explainable clarification batches, acceptance-criteria options for vague terms, and human-reviewed reply change proposals.

### Collaboration & Scope Control (Phase 5)
- **Immutable Baselines & Canonical Versioning:** Canonical JSON serialization + SHA-256 hashing; PostgreSQL triggers prevent modifying or deleting `baseline_versions` and `audit_chain`.
- **RBAC & Claim Comments:** Role-enforced (`owner`, `admin`/`editor`, `member`, `viewer`, external client) commenting and permissions.
- **Account-Free Client Portal (`/portal/[token]`):** CSPRNG share tokens and email verification codes stored hashed only; version-bound approval (auditable agreement record, **not** a certified e-signature).
- **Change Inbox & Scope Search:** Four-way request classification with mandatory human review/override and grounded "Was this included?" search against approved claims only.
- **Transactional Outbox:** Atomic event persistence with retry worker (external email dispatch requires `EMAIL_PROVIDER_URL` and `EMAIL_PROVIDER_API_KEY`).

### Extended Intake & Insights (Phase 6)
- **Safe Document Uploads & Isolated Parser (S7):** Strict size (10 MiB), extension, MIME, and magic-byte signature validation; tenant-isolated local object storage outside web root; isolated child-process parser with stripped env, 128 MB heap cap, 5 s `SIGKILL` timeout, and archive/decompression-bomb limits.
- **PDF & DOCX Evidence Viewer:** Multi-page PDF extraction (1-based `pageNumber`) and DOCX extraction (headings, paragraphs, tables with stable `paragraphId`, never invented page numbers), reprocessing history, review toggles, and claim-to-document linking.
- **Analytics & Insights:** Real database-computed most-missed clarification slots, time to approval (avg/median/pending), and changes per project with explicit metric definitions and date/project filters.

### Optional Features (Deliberately DISABLED by Default)
`PHASE6_OCR_ENABLED`, `PHASE6_VOICE_ENABLED`, `PHASE6_MULTILINGUAL_ENABLED` (Thanglish), `PHASE6_WEBHOOKS_ENABLED`, and `PHASE6_CACHE_ENABLED` all default to `false` in code and `.env.example`.

---

## System Architecture

```mermaid
flowchart TD
    User["Internal User"] --> Web["apps/web (Next.js 16.5.1 + React 19)"]
    Client["External Client"] --> Portal["/portal/[token]"]
    Web <--> API["apps/api (Fastify 5.2.1 + Zod OpenAPI)"]
    Portal --> API
    API -->|"withOrgTx (RLS)"| PG[("PostgreSQL 16 (FORCE RLS)")]
    API --> Boss["pg-boss v12"]
    Boss --> Worker["apps/worker (Pipeline + Outbox)"]
    Worker --> PG
    API --> Storage["LocalObjectStorage"]
    API --> Parser["documentParserWorker.cjs (Isolated)"]
    API --> Core["packages/core"]
```

Detailed docs:
- [System Architecture](./docs/architecture/system-architecture.md)
- [Backend Architecture](./docs/architecture/backend-architecture.md)
- [Database Design & ER Diagram](./docs/architecture/database-design.md)
- [Security Architecture](./docs/architecture/security-architecture.md)
- [Core Workflows](./docs/architecture/workflows.md)
- [Architecture Decision Records (`docs/decisions/`)](./docs/decisions/)

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| Frontend | Next.js `^16.0.0` (built with `16.5.1` Turbopack), React `19.1`, TanStack Query `5`, Zustand `5`, Tailwind CSS `4`, Lucide React |
| Backend | Fastify `5.2.1`, `fastify-type-provider-zod`, Drizzle ORM `0.38.4`, `pg-boss` `12.43.0`, Pino `9.6`, OpenTelemetry |
| Database & Cache | PostgreSQL 16 (`postgres:16-alpine`, `FORCE RLS`), Redis 7 (`redis:7-alpine`) |
| Document Processing | Isolated Node child process (`packages/core/src/documentParserWorker.cjs`), `docx` `^9.20.0` for exports |
| Testing | Jest `29.7`, `ts-jest`, Testcontainers (`@testcontainers/postgresql`), Playwright `1.66`, `@axe-core/playwright` |
| Optional Integrations | Groq / OpenAI-compatible LLM (`GROQ_API_KEY`), Upstash Redis REST, HTTP email provider (`EMAIL_PROVIDER_URL`) |

---

## Demo & Setup (Fresh Clone)

> No public live deployment URL is configured in this repository. Use the local seeded fictional demo environment below.

### Prerequisites
- Node.js 20+ (tested on Node 22)
- Docker Desktop (for PostgreSQL 16 and Redis 7)

### Steps

```bash
git clone <repository-url>
cd BriefReady
cp .env.example .env
npm ci

# Start PostgreSQL 16 and Redis 7
docker compose up -d

# Run SQL migrations (0001..0007) and seed fictional demo data
npm run db:migrate
npm run db:seed:demo

# Start API, worker, and web app (in separate terminals)
npm run dev:api      # http://localhost:4000 (OpenAPI docs at /docs)
npm run dev:worker   # pg-boss pipeline & outbox worker
npm run dev          # http://localhost:3000
```

See [docs/DEMO_GUIDE.md](./docs/DEMO_GUIDE.md) for fictional demo credentials (`owner@demo.briefready.local`, `editor@demo.briefready.local`, `viewer@demo.briefready.local`) and safe reset instructions (`npm run db:reset:demo`).

---

## Measured Results

All numbers below come directly from the canonical artifact [`docs/evaluation/results.json`](./docs/evaluation/results.json) (see full write-up in [`docs/evaluation/EVALUATION_REPORT.md`](./docs/evaluation/EVALUATION_REPORT.md)).

- **Unit regression suite:** `19/19` suites, `98/98` tests **PASSED**
- **PostgreSQL 16 integration tests:** Phase 4 (`2/2`), Phase 5 (`1/1`), Phase 6 (`1/1`), Worker (`3/3` + `2/2` recovery) **PASSED**
- **Playwright E2E + axe accessibility:** `2/2` **PASSED**
- **Local rule-only evaluation (`eval-100.json`, frozen 40-case test split):** Unsupported-Confirmed `0/80` (`0/198` across all 100 cases), Conflict Recall `50.0%`
- **30-case local brief benchmark (`npm run benchmark`):** Overall F1 `77.2%` (`80.9%` tuning / `68.5%` holdout), non-verbatim Confirmed `0`, mean latency `2.8 ms`
- **Live LLM comparison (`hybrid` / `model`):** `NOT MEASURED` (`GROQ_API_KEY` not configured)
- **Human user testing:** `0/8–10` Phase 5 sessions, `0/3` Gate 4 sessions (`NOT MEASURED`)

---

## Testing Commands

```bash
npm run check:encoding
node scripts/check-migrations.cjs
npm run evaluate
npm run benchmark
npx jest packages/core packages/contracts packages/evaluation apps/web --ci --silent
npx jest apps/api/src/__tests__/phase4DbAndWorkflow.test.ts apps/api/src/__tests__/phase5Integration.test.ts apps/api/src/__tests__/phase6Integration.test.ts --ci
npm run lint
npm run build
npm run test:e2e
```

---

## Security & Limitations

- Full threat/security details: [docs/architecture/security-architecture.md](./docs/architecture/security-architecture.md).
- **Pre-existing test issue:** `apps/api/src/__tests__/apiPostgres.test.ts` fails in Jest CJS mode due to `@fastify/cookie` v11 dynamically importing `cookie` (ESM) without `--experimental-vm-modules`.
- **Not penetration-tested** and **no production-scale load test** has been run.
- **Approval records** are auditable SHA-256-bound agreements, **not** legally certified electronic signatures.
- **External services:** Live LLM extraction and transactional email require configuring API keys/endpoints in `.env`.
- **License:** [MIT](./LICENSE).
