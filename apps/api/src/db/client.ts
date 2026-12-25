import { drizzle, PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';
import * as schema from './schema';

export type DbClient = PostgresJsDatabase<typeof schema>;

export function createDb(databaseUrl: string) {
  const client = postgres(databaseUrl, { max: 10 });
  const db = drizzle(client, { schema });
  return { client, db };
}

/**
 * Executes a callback inside a transaction with `app.current_org_id` set
 * so PostgreSQL Row-Level Security (FORCE ROW LEVEL SECURITY) enforces tenant isolation.
 */
export async function withOrgTx<T>(
  db: DbClient,
  orgId: string,
  fn: (tx: DbClient) => Promise<T>
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.current_org_id', ${orgId}, true)`);
    return fn(tx as unknown as DbClient);
  });
}
