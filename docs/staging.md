# Phase 2 Local & Staging Guide (2.2, 2.11, 2.12)

## Local Environment (2.2)
Start PostgreSQL 16 (with non-superuser `briefready_app` role) and Redis 7:
```bash
docker compose up -d
npm run db:migrate
npm run db:seed
```
Run the API, Worker, and Web app in separate terminals:
```bash
npm run dev:api
npm run dev:worker
npm run dev
```

## Staging Deployment (2.12)
Deploy `apps/web` (Next.js 16), `apps/api` (Fastify), and `apps/worker` with managed PostgreSQL and Redis:
- `DATABASE_ADMIN_URL` — used only for `npm run db:migrate` & `npm run db:seed`.
- `DATABASE_URL` — connects as `briefready_app` (`NOBYPASSRLS`) so PostgreSQL RLS enforces tenant isolation.
- `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` — distributed rate limiting and daily token budget.
- `NEXT_PUBLIC_API_URL` — public URL of `apps/api` for `apps/web`.
- `CORS_ORIGIN` — public URL of `apps/web`.
- `OTEL_ENABLED=true` — enables OpenTelemetry tracing in `apps/api`.

### Staging Smoke Test
```bash
curl -fsS https://<api-url>/health
curl -fsS https://<api-url>/openapi.json | head -c 200
```
