# ADR-003: Immutable Baselines and Canonical SHA-256 Hashing

- **Status:** Accepted (implemented in Phase 5)
- **Context:** Scope approvals must unambiguously bind to the exact set of claims a client reviewed, and historical approved versions must never be silently overwritten.
- **Decision:** Serialize baseline claim snapshots canonically and store a SHA-256 hash in `baseline_versions`. Protect `baseline_versions` and `audit_chain` with PostgreSQL triggers blocking `UPDATE` and `DELETE`. Project hard-deletes do not cascade-delete immutable history.
- **Alternatives considered:** Mutable baseline rows with an `updated_at` column (rejected because edits would invalidate prior approvals).
- **Consequences:** Identical canonical snapshots always produce the same hash; stale or mismatched approvals are rejected.
- **Trade-offs:** Approval records are auditable agreements, **not** legally certified electronic signatures.
