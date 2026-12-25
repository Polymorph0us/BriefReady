# Backend Architecture

The backend lives in `apps/api` (Fastify v5 + `fastify-type-provider-zod` + Drizzle ORM + `postgres.js`).

## Request Lifecycle

1. **Ingress & Telemetry:** Fastify assigns a UUID request ID and opens an OpenTelemetry span (`apps/api/src/app.ts`). Pino logs redact sensitive content.
2. **CORS, Cookies, & OpenAPI:** Configured via `@fastify/cors`, `@fastify/cookie`, `@fastify/swagger`, and `@fastify/swagger-ui` (available at `/docs` and `/openapi.json`).
3. **Authentication & CSRF (`authenticate` in `apps/api/src/app.ts`):**
   - Reads HTTP-only session cookie (`SESSION_COOKIE_NAME`) and validates it against the `sessions` table.
   - Enforces `X-CSRF-Token` header on mutating verbs (`POST`, `PUT`, `PATCH`, `DELETE`).
   - Attaches `req.authUser` (`id`, `email`, `name`, `orgId`, `orgName`, `role`).
4. **Validation:** Every route uses Zod schemas compiled by `validatorCompiler` and `serializerCompiler`. Invalid payloads return structured `400 VALIDATION_ERROR`.
5. **Tenant-Isolated Transactions (`withOrgTx` in `apps/api/src/db/client.ts`):**
   - Wraps database queries in a transaction executing `SET LOCAL app.current_org_id = '<orgId>'`.
   - Enforced at the PostgreSQL layer via `FORCE ROW LEVEL SECURITY` using the non-bypass `briefready_app` role.
6. **Domain Route Modules:**
   - Core Auth, Projects, Sources, Jobs, SSE Progress: `apps/api/src/app.ts`
   - Threads, Conflicts, Questions/Answers, Reply Proposals, Playbooks, Exports, Corrections: `apps/api/src/phase4Routes.ts`
   - Baselines, Immutable Versions, RBAC Comments, Share Links, Client Portal, Approvals, Audit Chain, Change Inbox, Scope Search: `apps/api/src/phase5Routes.ts`
   - Safe Document Uploads, Isolated Parsing, Evidence Viewer, Claim Linking, Analytics Dashboard: `apps/api/src/phase6Routes.ts`
7. **Error Handling:** Typed `AppError` instances serialize to `{ error: { code, message, requestId, details? } }`. Unhandled errors log safely and return `500 INTERNAL_ERROR`.
8. **Background Processing (`apps/worker`):**
   - `worker.ts`: Consumes durable `pg-boss` v12 jobs and executes the 6 independent pipeline stages (`segment` → `extract` → `verify` → `map_slots` → `detect_conflicts` → `draft_questions`).
   - `outboxWorker.ts`: Polls `outbox_events` and dispatches notifications with bounded retries and backoff when `EMAIL_PROVIDER_URL` is configured.
