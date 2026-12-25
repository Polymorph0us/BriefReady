# ADR-005: Transactional Outbox and pg-boss Durable Jobs

- **Status:** Accepted (implemented in Phases 3 & 5)
- **Context:** Sending emails or running AI analysis pipelines directly inside HTTP request handlers risks lost events or duplicate side effects on transient failures.
- **Decision:** Persist domain events and `outbox_events` in the same PostgreSQL transaction (`outboxWorker.ts` retries delivery with backoff), and execute async analysis jobs via `pg-boss` v12 backed by PostgreSQL.
- **Alternatives considered:** Adding RabbitMQ or Kafka (rejected as unnecessary infrastructure for this scale).
- **Consequences:** One database serves both relational state and durable queues; verified via worker restart/recovery tests (`apps/worker/src/__tests__/failureAndDemo.test.ts`).
- **Trade-offs:** External email delivery requires setting `EMAIL_PROVIDER_URL` and `EMAIL_PROVIDER_API_KEY`.
