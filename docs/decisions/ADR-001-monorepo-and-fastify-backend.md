# ADR-001: Monorepo with Fastify API and Next.js Frontend

- **Status:** Accepted (implemented in Phase 2)
- **Context:** The original Phase 0 prototype ran as a single Next.js app. Background jobs (`pg-boss`), long-running document parsing, OpenAPI contracts, and strict tenant-isolated database access outgrew stateless route handlers.
- **Decision:** Adopt an npm-workspaces monorepo with `apps/web` (Next.js 16.5.1), `apps/api` (Fastify v5 + Zod OpenAPI), `apps/worker` (`pg-boss` v12 + outbox worker), `packages/contracts`, `packages/core`, and `packages/evaluation`.
- **Alternatives considered:** Keeping all logic inside Next.js API routes (rejected due to poor worker lifecycle and tight coupling).
- **Consequences:** Clean separation of browser-safe core logic and server-only code (`@briefready/core/phase6`); slightly higher local setup complexity mitigated by Docker Compose.
- **Trade-offs:** Cross-workspace TypeScript checking takes longer but catches contract drift early.
