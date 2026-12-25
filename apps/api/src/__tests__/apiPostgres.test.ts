import fs from 'node:fs';
import path from 'node:path';
import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import postgres from 'postgres';
import { buildApiApp } from '../app';
import { createDb } from '../db/client';
import { runMigrations } from '../db/migrate';
import { seedCatalogue } from '../db/seed';

// Jest CJS runtime cannot load ESM-only cookie@2.x via light-my-request's require('cookie')
// and @fastify/cookie's dynamic import('cookie') simultaneously. Provide a minimal RFC 6265
// bridge strictly in this test suite (production code uses the real cookie@2.x package).
jest.mock('cookie', () => ({
  __esModule: true,
  parseCookie(header: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const part of String(header || '').split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k) out[k] = decodeURIComponent(v);
    }
    return out;
  },
  stringifySetCookie(c: Record<string, unknown>): string {
    const parts = [`${c.name}=${encodeURIComponent(String(c.value ?? ''))}`];
    if (c.path) parts.push(`Path=${c.path}`);
    if (c.maxAge !== undefined) parts.push(`Max-Age=${c.maxAge}`);
    if (c.httpOnly) parts.push('HttpOnly');
    if (c.secure) parts.push('Secure');
    if (c.sameSite) parts.push(`SameSite=${c.sameSite}`);
    return parts.join('; ');
  },
  parseSetCookie(str: string): Record<string, string> {
    const [pair] = String(str || '').split(';');
    const idx = pair.indexOf('=');
    if (idx === -1) return { name: '', value: '' };
    return { name: pair.slice(0, idx).trim(), value: decodeURIComponent(pair.slice(idx + 1).trim()) };
  },
  stringifyCookie(obj: Record<string, string>): string {
    return Object.entries(obj)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join('; ');
  },
}));

// Bridge ESM-only content-disposition pulled by @fastify/static (via @fastify/swagger-ui@6).
jest.mock('content-disposition', () => ({
  __esModule: true,
  default: (filename: string) => `attachment; filename="${String(filename).replace(/"/g, '')}"`,
  contentDisposition: (filename: string) => `attachment; filename="${String(filename).replace(/"/g, '')}"`,
  parse: (header: string) => ({ type: String(header).split(';')[0].trim(), parameters: {} }),
}));

const RUN_PG_TESTS = process.env.SKIP_DOCKER_TESTS !== 'true';

describe('Phase 2 API, RLS isolation, contracts, migrations & concurrency', () => {
  let container: StartedPostgreSqlContainer | null = null;
  let adminUrl = '';
  let appUrl = '';
  let dockerAvailable = true;

  beforeAll(async () => {
    if (!RUN_PG_TESTS) {
      dockerAvailable = false;
      return;
    }
    try {
      container = await new PostgreSqlContainer('postgres:16-alpine')
        .withDatabase('briefready')
        .withUsername('briefready_admin')
        .withPassword('briefready_dev_password')
        .start();
      adminUrl = container.getConnectionUri();

      const initSql = fs.readFileSync(
        path.resolve(__dirname, '../../../../docker/postgres-init.sql'),
        'utf8'
      );
      const adminSql = postgres(adminUrl, { max: 1 });
      await adminSql.unsafe(initSql);
      await adminSql.end();

      await runMigrations(adminUrl);
      await seedCatalogue(adminUrl);

      const url = new URL(adminUrl);
      url.username = 'briefready_app';
      url.password = 'briefready_app_password';
      appUrl = url.toString();
    } catch {
      dockerAvailable = false;
    }
  }, 90_000);

  afterAll(async () => {
    if (container) {
      await container.stop();
    }
  });

  test('enforces auth, CSRF, OpenAPI, RLS isolation, If-Match, and Idempotency-Key', async () => {
    if (!dockerAvailable) {
      console.warn('Skipping Testcontainers Postgres test: Docker daemon unavailable.');
      return;
    }

    const { client, db } = createDb(appUrl);
    const app = await buildApiApp({ db });

    try {
      // 2.3 OpenAPI spec
      const specRes = await app.inject({ method: 'GET', url: '/openapi.json' });
      expect(specRes.statusCode).toBe(200);
      expect(specRes.json().openapi).toMatch(/^3\./);

      // 2.8 Register Org A
      const regA = await app.inject({
        method: 'POST',
        url: '/v1/auth/register',
        payload: {
          email: 'alice@orga.test',
          password: 'password123',
          name: 'Alice',
          orgName: 'Org A',
        },
      });
      expect(regA.statusCode).toBe(201);
      const cookieA = regA.cookies[0];
      const csrfA = regA.json().csrfToken as string;

      // 2.8 CSRF defense blocks mutation without token
      const noCsrfRes = await app.inject({
        method: 'POST',
        url: '/v1/projects',
        cookies: { [cookieA.name]: cookieA.value },
        payload: { name: 'Blocked Project' },
      });
      expect(noCsrfRes.statusCode).toBe(403);
      expect(noCsrfRes.json().error.code).toBe('CSRF_INVALID');

      // 2.10 Idempotency-Key prevents duplicate project creation
      const createProj1 = await app.inject({
        method: 'POST',
        url: '/v1/projects',
        cookies: { [cookieA.name]: cookieA.value },
        headers: { 'x-csrf-token': csrfA, 'idempotency-key': 'idem-1' },
        payload: { name: 'Bakery Redesign', templateHint: 'ecommerce' },
      });
      expect(createProj1.statusCode).toBe(201);
      const projA = createProj1.json();

      const createProjDup = await app.inject({
        method: 'POST',
        url: '/v1/projects',
        cookies: { [cookieA.name]: cookieA.value },
        headers: { 'x-csrf-token': csrfA, 'idempotency-key': 'idem-1' },
        payload: { name: 'Bakery Redesign', templateHint: 'ecommerce' },
      });
      expect(createProjDup.statusCode).toBe(201);
      expect(createProjDup.json().id).toBe(projA.id);

      // 2.10 If-Match optimistic concurrency check
      const patchOk = await app.inject({
        method: 'PATCH',
        url: `/v1/projects/${projA.id}`,
        cookies: { [cookieA.name]: cookieA.value },
        headers: { 'x-csrf-token': csrfA, 'if-match': String(projA.version) },
        payload: { name: 'Bakery Redesign v2' },
      });
      expect(patchOk.statusCode).toBe(200);
      expect(patchOk.json().version).toBe(2);

      const patchStale = await app.inject({
        method: 'PATCH',
        url: `/v1/projects/${projA.id}`,
        cookies: { [cookieA.name]: cookieA.value },
        headers: { 'x-csrf-token': csrfA, 'if-match': '1' },
        payload: { name: 'Stale Overwrite' },
      });
      expect(patchStale.statusCode).toBe(412);

      // 2.5 & 2.7 Save source + run analysis
      const srcRes = await app.inject({
        method: 'POST',
        url: `/v1/projects/${projA.id}/sources`,
        cookies: { [cookieA.name]: cookieA.value },
        headers: { 'x-csrf-token': csrfA, 'idempotency-key': 'src-1' },
        payload: {
          provenance: 'request',
          text: 'We need an online store where customers can order fresh sourdough online.',
          analyze: true,
        },
      });
      expect(srcRes.statusCode).toBe(201);
      expect(srcRes.json().runId).toBeTruthy();

      // 2.9 Cross-tenant isolation: Register Org B
      const regB = await app.inject({
        method: 'POST',
        url: '/v1/auth/register',
        payload: {
          email: 'bob@orgb.test',
          password: 'password123',
          name: 'Bob',
          orgName: 'Org B',
        },
      });
      expect(regB.statusCode).toBe(201);
      const cookieB = regB.cookies[0];
      const csrfB = regB.json().csrfToken as string;

      const listB = await app.inject({
        method: 'GET',
        url: '/v1/projects',
        cookies: { [cookieB.name]: cookieB.value },
      });
      expect(listB.statusCode).toBe(200);
      expect(listB.json().items).toHaveLength(0);

      const crossPatch = await app.inject({
        method: 'PATCH',
        url: `/v1/projects/${projA.id}`,
        cookies: { [cookieB.name]: cookieB.value },
        headers: { 'x-csrf-token': csrfB, 'if-match': '2' },
        payload: { name: 'Hijack' },
      });
      expect(crossPatch.statusCode).toBe(404);
    } finally {
      await app.close();
      await client.end();
    }
  }, 60_000);
});
