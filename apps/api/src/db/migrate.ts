import fs from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';

export async function runMigrations(databaseUrl: string): Promise<void> {
  const sql = postgres(databaseUrl, { max: 1 });
  try {
    const migrationsDir = path.join(__dirname, 'migrations');
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of files) {
      const ddl = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      await sql.unsafe(ddl);
    }
  } finally {
    await sql.end();
  }
}

if (require.main === module) {
  const url =
    process.env.DATABASE_ADMIN_URL ||
    process.env.DATABASE_URL ||
    'postgres://briefready_admin:briefready_dev_password@localhost:5432/briefready';
  runMigrations(url)
    .then(() => {
      console.log('Migrations applied successfully.');
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
