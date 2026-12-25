# Core Workflows

All diagrams below reflect implemented application flows.

## 1. Document Upload, Isolated Parsing & Claim Traceability (Phase 6)

```mermaid
sequenceDiagram
    actor Owner
    participant UI as DocumentsPanel
    participant API as POST /v1/projects/:id/documents
    participant Store as LocalObjectStorage
    participant Worker as documentParserWorker.cjs
    participant DB as PostgreSQL 16 (RLS)

    Owner->>UI: Select PDF or DOCX (max 10 MiB)
    UI->>API: Base64 payload + X-CSRF-Token
    API->>API: validateDocumentUpload() (ext, MIME, magic bytes, SHA-256)
    API->>Store: putObject(tenants/org/projects/proj/uuid.ext)
    API->>Worker: spawn(--max-old-space-size=128, stripped env, 5s timeout)
    Worker-->>API: Structured pages (PDF 1-based) or paragraphs/tables (DOCX)
    API->>DB: Insert documents, document_processing_runs, document_evidence, audit_chain
    API-->>UI: 201 Created { document, run, evidenceCount }
    Owner->>UI: Verify evidence & link to project claim
    UI->>API: POST /v1/claims/:claimId/document-evidence
```

## 2. Baseline Versioning, Client Portal & Version-Bound Approval (Phase 5)

```mermaid
sequenceDiagram
    actor Owner
    actor Client
    participant API as apps/api (phase5Routes)
    participant DB as PostgreSQL 16
    participant Outbox as outboxWorker

    Owner->>API: Create immutable baseline version
    API->>DB: Compute canonical SHA-256 hash & insert baseline_versions
    Owner->>API: Create share link (expiry configured)
    API->>DB: Store token_hash only + enqueue outbox_events
    Outbox-->>Client: Email link (when EMAIL_PROVIDER_URL configured)
    Client->>API: Open /portal/[token] (no account required)
    Client->>API: Submit answers (specific / not_sure / you_decide)
    Client->>API: Request email verification code (code_hash stored)
    Client->>API: Approve baseline with exact versionHash + code
    API->>DB: Verify hash matches current version & insert approvals + audit_chain
```

## 3. Change Inbox & Four-Way Classification (Phase 5)

```mermaid
flowchart LR
    Req["New Client Request"] --> Compare["Compare vs Approved Baseline Claims"]
    Compare --> Classify["Suggest: IN_SCOPE | SCOPE_CHANGE | NEW_REQUEST | UNCLEAR"]
    Classify --> Evidence["Attach Evidence Quotes & Explanation"]
    Evidence --> Human{"Authorized Human Review"}
    Human -->|"Accept / Override"| CR["Create Formal Change Request + Audit Entry"]
    Human -->|"Reject"| Hist["Retain Review History (Scope Unchanged)"]
```
