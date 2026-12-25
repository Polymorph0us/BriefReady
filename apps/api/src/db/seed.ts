import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { DECISION_CATALOGUE } from '@briefready/core';
import { catalogues, catalogueVersions, slots } from './schema';

export const DEFAULT_CATALOGUE_ID = 'web-ecom-default';
export const DEFAULT_CATALOGUE_VERSION_ID = 'web-ecom-default-v1';

export async function seedCatalogue(databaseUrl: string): Promise<void> {
  const client = postgres(databaseUrl, { max: 1 });
  const db = drizzle(client);
  try {
    await db
      .insert(catalogues)
      .values({ id: DEFAULT_CATALOGUE_ID, name: 'Website & E-Commerce Decision Catalogue' })
      .onConflictDoNothing();

    await db
      .insert(catalogueVersions)
      .values({
        id: DEFAULT_CATALOGUE_VERSION_ID,
        catalogueId: DEFAULT_CATALOGUE_ID,
        version: 1,
      })
      .onConflictDoNothing();

    for (const entry of DECISION_CATALOGUE) {
      await db
        .insert(slots)
        .values({
          id: `${DEFAULT_CATALOGUE_VERSION_ID}:${entry.slot.id}`,
          catalogueVersionId: DEFAULT_CATALOGUE_VERSION_ID,
          ruleId: entry.ruleId,
          name: entry.slot.name,
          category: entry.slot.category,
          singleValued: entry.slot.singleValued,
          required: entry.slot.required,
          question: entry.question,
        })
        .onConflictDoNothing();
    }
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  const url =
    process.env.DATABASE_ADMIN_URL ||
    process.env.DATABASE_URL ||
    'postgres://briefready_admin:briefready_dev_password@localhost:5432/briefready';
  seedCatalogue(url)
    .then(() => {
      console.log('Seeded Decision Catalogue v1.');
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
