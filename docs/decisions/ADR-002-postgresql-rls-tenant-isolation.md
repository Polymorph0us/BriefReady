# ADR-002: PostgreSQL 16 with Forced Row-Level Security

- **Status:** Accepted (implemented in Phase 2, extended through Phase 6)
- **Context:** BriefReady stores sensitive multi-tenant client briefs, approvals, and uploaded documents. Relying solely on `WHERE org_id = ?` in application queries risks cross-tenant leakage if a single query omits the filter.
- **Decision:** Enforce `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` on every tenant-scoped table using `current_setting('app.current_org_id', true)::uuid`. The runtime role (`briefready_app`) is `NOBYPASSRLS` and every query executes inside `withOrgTx`.
- **Alternatives considered:** Application-layer filtering only (rejected as error-prone); database-per-tenant (rejected as excessive operational overhead).
- **Consequences:** Cross-tenant queries fail closed even if a route handler omits an explicit filter, verified in `phase5Integration.test.ts` and `phase6Integration.test.ts`.
- **Trade-offs:** External token-hash lookups require an isolated pre-auth lookup step before entering the tenant transaction.
