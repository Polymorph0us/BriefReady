# Database Design & ER Diagram

Schema is managed via forward-only SQL migrations in `apps/api/src/db/migrations/` (`0001_init.sql` through `0007_phase6_intake_insights.sql`) and mapped with Drizzle ORM in `apps/api/src/db/schema.ts`.

## Entity Relationship Diagram (Implemented Tables)

```mermaid
erDiagram
    organisations ||--o{ memberships : has
    users ||--o{ memberships : belongs_to
    users ||--o{ sessions : owns
    organisations ||--o{ projects : owns
    projects ||--o{ sources : contains
    sources ||--o{ segments : split_into
    projects ||--o{ analysis_runs : records
    projects ||--o{ analysis_jobs : queues
    projects ||--o{ claims : tracks
    claims ||--o{ evidence : supported_by
    sources ||--o{ evidence : quotes
    claims ||--o{ relations : links
    projects ||--o{ thread_messages : parses
    projects ||--o{ conflicts : detects
    projects ||--o{ project_questions : asks
    project_questions ||--o{ question_answers : answered_by
    projects ||--o{ reply_proposals : proposes
    playbooks ||--o{ playbook_versions : versions
    projects ||--o{ baselines : defines
    baselines ||--o{ baseline_versions : snapshots
    claims ||--o{ claim_comments : discusses
    baseline_versions ||--o{ share_links : shares
    share_links ||--o{ verification_codes : verifies
    share_links ||--o{ client_portal_submissions : collects
    baseline_versions ||--o{ approvals : binds
    projects ||--o{ change_inbox_items : receives
    change_inbox_items ||--o{ change_requests : promotes
    organisations ||--o{ outbox_events : emits
    organisations ||--o{ audit_chain : logs
    projects ||--o{ documents : stores
    documents ||--o{ document_processing_runs : tracks
    documents ||--o{ document_evidence : extracts
    claims ||--o{ claim_document_evidence : links
    document_evidence ||--o{ claim_document_evidence : backs
```

## Key Database Guarantees

- **Tenant Isolation (RLS):** All tenant-scoped tables run `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` checking `org_id = current_setting('app.current_org_id', true)::uuid`. The runtime role `briefready_app` is `NOBYPASSRLS`.
- **Immutability Triggers (`0006_phase5_collab.sql`):**
  - `baseline_versions_immutable` blocks `UPDATE` and `DELETE` on `baseline_versions`.
  - `audit_chain_immutable` blocks `UPDATE` and `DELETE` on `audit_chain`.
  - Hard-deleting a project does **not** cascade-delete `baseline_versions`, `approvals`, or `audit_chain`.
- **Migration Discipline:** Verified by `node scripts/check-migrations.cjs` (7 sequential SQL files).
