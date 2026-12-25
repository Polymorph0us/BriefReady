# BriefReady Demonstration Guide

> **Notice:** All accounts and records created by `demoSeed.ts` are **100% fictional** and intended strictly for **local development / portfolio demonstration**. The seed script refuses to run when `NODE_ENV=production`.

## Fictional Demo Accounts

Password (local demo only): `demo-local-only-password`

| Role | Email | Purpose |
| --- | --- | --- |
| Owner | `owner@demo.briefready.local` | Full project, baseline, sharing, document, and change-inbox control |
| Editor (`admin`) | `editor@demo.briefready.local` | Review claims, manage questions, comment on claims |
| Viewer | `viewer@demo.briefready.local` | Read-only access to verify RBAC enforcement |

## Setup Commands

```bash
# 1. Start PostgreSQL 16 and Redis 7
docker compose up -d

# 2. Run migrations (0001..0007)
npm run db:migrate

# 3. Seed fictional demo environment (idempotent)
npm run db:seed:demo

# 4. Reset mutable demo records safely (never touches non-demo orgs)
npm run db:reset:demo
```

## Recommended Walkthrough

1. Sign in as `owner@demo.briefready.local`.
2. Open **Artisanal Bakery Storefront (Demo)**.
3. Inspect the **Confirmed** claims (`Stripe checkout`, `15-mile delivery radius`) and the **OPEN** acceptance-criteria question (`"fast"`).
4. Open **Documents & Evidence Viewer (Phase 6)** to inspect the linked `bakery-scope-demo.pdf` Page 1 and Page 2 evidence records.
5. Open **Analytics & Insights (Phase 6)** to view real computed metrics (`4h` time to approval, `1` open acceptance-criteria slot, `1` incoming / `1` accepted `SCOPE_CHANGE`).
6. Open the **Phase 5** collaboration panel to inspect the immutable `Bakery Scope v1` baseline, canonical SHA-256 hash, approval record, and accepted change request.
7. Optionally sign in as `viewer@demo.briefready.local` to verify read-only role restrictions.

> **Immutability Note:** `db:reset:demo` intentionally clears only mutable demo records (`projects`, `claims`, `documents`, `change_inbox_items`, `change_requests`, etc.). Immutable `baseline_versions`, `approvals`, and `audit_chain` rows remain protected by database triggers.
