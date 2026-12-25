# BriefReady Evaluation Report

All numbers in this report match the canonical source-of-truth artifact at [`docs/evaluation/results.json`](./results.json) (generated `2026-12-25`).

## 1. Methodology & Environment

- **OS / Runtime:** Windows local development machine, Docker 29.7.2, PostgreSQL 16 (`postgres:16-alpine` via Testcontainers).
- **External Keys:** `GROQ_API_KEY` and `EMAIL_PROVIDER_URL` were **not configured** during this run. Live LLM comparisons (`hybrid`, `model`, `plain-prompt`) are therefore reported honestly as `NOT MEASURED`.
- **Core Categories Kept Separate:**
  1. Automated functional/integration/E2E tests.
  2. Deterministic local-rule benchmarks (`eval-100.json` and 30-case brief benchmark).
  3. Live external integrations (`NOT MEASURED` without API keys).
  4. Human user testing (`0/8–10` Phase 5, `0/3` Gate 4 — `NOT MEASURED`).

## 2. Phase 1 Evaluation (`npm run evaluate`)

Dataset: `benchmarks/eval-100.json` (100 labeled cases; frozen `test` split = 40 cases).

| Mode | Split | Unsupported-Confirmed | Confirmed P / R | Unclear P / R | Conflict Recall | Missing P / R |
| --- | --- | --- | --- | --- | --- | --- |
| local | test (frozen) | 0/80 | 10.0% / 100.0% | 36.4% / 100.0% | 50.0% | 38.1% / 100.0% |
| local | all (100) | 0/198 | 33.3% / 82.5% | 47.4% / 80.7% | 50.0% | 51.4% / 94.7% |

> **Honest Note:** High recall with low `Confirmed` precision in rule-only mode reflects the conservative deterministic baseline. Verbatim quote gating kept `Unsupported-Confirmed` at `0/80` (frozen test) and `0/198` (all 100).

## 3. 30-Case Local Brief Benchmark (`npm run benchmark`)

| Split | Confirmed F1 (P / R) | Unclear F1 (P / R) | Missing F1 (P / R) | Overall F1 | Non-Verbatim Confirmed | Latency (mean / p50 / p95 ms) |
| --- | --- | --- | --- | --- | --- | --- |
| tuning (20) | 88.6% (90.7% / 86.7%) | 86.5% (94.1% / 80.0%) | 74.2% (90.7% / 62.8%) | 80.9% | 0 | 3.0 / 1.2 / 7.9 |
| holdout (10) | 72.2% (86.7% / 61.9%) | 70.6% (75.0% / 66.7%) | 65.5% (90.5% / 51.4%) | 68.5% | 0 | 2.3 / 0.6 / 10.2 |
| all (30) | 83.9% (89.7% / 78.8%) | 81.5% (88.0% / 75.9%) | 71.6% (90.7% / 59.1%) | 77.2% | 0 | 2.8 / 1.1 / 10.2 |

## 4. Automated Test & Static Check Results

| Suite | Command | Result |
| --- | --- | --- |
| Unit regression (`core`, `contracts`, `evaluation`, `web`) | `npx jest packages/core packages/contracts packages/evaluation apps/web --ci --silent` | **PASSED** (19/19 suites, 98/98 tests) |
| Phase 4 DB indexes & workflow (Postgres 16) | `npx jest apps/api/src/__tests__/phase4DbAndWorkflow.test.ts --ci` | **PASSED** (2/2) |
| Phase 5 collab, immutability, RLS, audit (Postgres 16) | `npx jest apps/api/src/__tests__/phase5Integration.test.ts --ci` | **PASSED** (1/1) |
| Phase 6 upload, parser, RLS, analytics (Postgres 16) | `npx jest apps/api/src/__tests__/phase6Integration.test.ts --ci` | **PASSED** (1/1) |
| Worker & kill/restart recovery (Postgres 16) | `npx jest apps/worker/src/__tests__ --ci` | **PASSED** (3/3 worker, 2/2 failure/demo) |
| Playwright E2E + axe accessibility | `npm run test:e2e` | **PASSED** (2/2) |
| Migrations check | `node scripts/check-migrations.cjs` | **PASSED** (7 files) |
| Encoding check | `npm run check:encoding` | **PASSED** |
| ESLint | `npm run lint` | **PASSED** (0 errors, 0 warnings) |
| TypeScript (`tsc --noEmit` × 6 workspaces) | per-workspace `tsc --noEmit` | **PASSED** |
| Next.js 16.5.1 Turbopack build | `npm run build` | **PASSED** |

## 5. Known Limitations & Failures

- **Pre-existing test failure:** `apps/api/src/__tests__/apiPostgres.test.ts` fails in Jest CJS mode because `@fastify/cookie` v11 dynamically imports `cookie` (ESM) without `--experimental-vm-modules`.
- **Live LLM & Email Providers:** `NOT MEASURED` without `GROQ_API_KEY` / `EMAIL_PROVIDER_URL`.
- **Human User Testing:** `0/8–10` Phase 5 sessions (`docs/phase5-user-testing.md`) and `0/3` Gate 4 sessions (`docs/user-validation-gate4.md`) completed.
- **No external penetration test** has been performed.
- **No production-scale load test** has been performed; latency numbers above are local rule-engine timings only.

## 6. Reproducibility Commands

```bash
npm ci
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
