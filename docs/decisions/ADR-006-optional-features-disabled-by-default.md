# ADR-006: Optional Features Disabled by Default

- **Status:** Accepted (implemented in Phase 6)
- **Context:** Optional features (OCR, voice transcription, Thanglish multilingual normalization, signed webhooks, tenant-isolated caching) require external services, specialized evaluation datasets, or real consumers.
- **Decision:** Guard all five optional Phase 6 features behind explicit environment flags (`PHASE6_*_ENABLED`), all defaulting to `false`.
- **Alternatives considered:** Shipping partial stubs enabled in the UI (rejected to prevent misleading users or lowering reliability).
- **Consequences:** Only verified mandatory features are exposed to users; zero fabricated metrics or unverified OCR/multilingual claims.
- **Trade-offs:** Enabling any optional feature in the future requires implementing and verifying its own acceptance tests first.
