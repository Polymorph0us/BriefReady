# Security Architecture

This document distinguishes **implemented protections** from **planned or optional improvements**. Do not interpret this as a claim of formal certification or penetration testing.

## Implemented Protections

| Layer | Control | Implementation Reference |
| --- | --- | --- |
| Tenant Isolation | PostgreSQL `FORCE ROW LEVEL SECURITY` + `NOBYPASSRLS` role (`briefready_app`) + `withOrgTx` transaction scoping | `docker/postgres-init.sql`, `apps/api/src/db/client.ts`, migrations `0001..0007` |
| Authentication | `scrypt` password hashing, HTTP-only session cookies, CSRF header validation on mutating requests | `apps/api/src/auth.ts`, `apps/api/src/app.ts` |
| RBAC | Backend permission matrix (`owner`, `admin`/`editor`, `member`, `viewer`, external client) enforced via `hasPermission` | `packages/core/src/phase5.ts`, `apps/api/src/phase5Routes.ts` |
| Share Links & Approval | CSPRNG share tokens and email verification codes stored **SHA-256 hashed only**; constant-time `timingSafeEqual`; expiry, revocation, and max-attempt lockouts | `packages/core/src/phase5.ts`, `apps/api/src/phase5Routes.ts` |
| Version Integrity | Canonical JSON serialization + SHA-256 hash; DB trigger prevents `UPDATE`/`DELETE` on `baseline_versions`; approvals bind to exact hash | `packages/core/src/phase5.ts`, `0006_phase5_collab.sql` |
| Audit Integrity | Append-only hash-linked `audit_chain` (`prevHash` → `entryHash`); DB trigger blocks mutations; verification script `scripts/verify-audit.cjs` | `apps/api/src/auditAndOutbox.ts`, `scripts/verify-audit.cjs` |
| Document Upload & Parser (S7) | Extension + MIME allowlist, size limit (10 MiB), magic-byte signature checks (`%PDF-`, `PK\x03\x04`), sanitized filenames, tenant-isolated storage keys outside web root, isolated child process with stripped env, `--max-old-space-size=128`, 5s `SIGKILL` timeout, archive/decompression-bomb caps | `packages/core/src/phase6.ts`, `packages/core/src/documentParserWorker.cjs` |
| Prompt Injection & Verification | Delimited untrusted input, strict Zod output schemas, exact substring quote verification, fail-closed entailment verification | `packages/core/src/supportChecks.ts`, `entailmentVerifier.ts`, `packages/core/src/__tests__/promptInjection.test.ts` |
| Privacy & Redaction | Contact/PII redaction with offset mapping before LLM calls; Pino log redaction; `X-Content-Type-Options: nosniff` on downloads | `packages/core/src/redaction.ts`, `apps/api/src/telemetry.ts` |

## Limitations & Planned Improvements

- No external penetration test has been conducted.
- Hash-linked `audit_chain` detects application-level tampering but does not independently defend against privileged database superusers.
- External email delivery requires configuring `EMAIL_PROVIDER_URL` and `EMAIL_PROVIDER_API_KEY`.
- Production deployments should replace `LocalObjectStorage` with managed object storage (e.g., S3/R2/GCS) implementing `ObjectStorageProvider`.
- Optional features (OCR, voice input, Thanglish multilingual normalization, signed webhooks, tenant-isolated cache) remain **disabled** by default.
