/**
 * Starts a local PostgreSQL server for development without installing PostgreSQL.
 * Data is persisted in ./.data/postgres (git-ignored).
 *
 * Settings (optional env vars): LOCAL_PG_PORT, LOCAL_PG_USER, LOCAL_PG_PASSWORD, LOCAL_PG_DB
 * Must match DATABASE_URL in backend/.env.
 */
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const databaseDir = resolve(root, '.data', 'postgres');
const port = Number(process.env.LOCAL_PG_PORT ?? 5432);
const user = process.env.LOCAL_PG_USER ?? 'postgres';
const password = process.env.LOCAL_PG_PASSWORD ?? 'postgres';
const database = process.env.LOCAL_PG_DB ?? 'finnish_content';

const pg = new EmbeddedPostgres({
  databaseDir,
  user,
  password,
  port,
  persistent: true,
  // Force UTF-8: on Windows initdb otherwise defaults to the ANSI code page (WIN1252),
  // which cannot store emojis or many non-Latin characters.
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
});

async function main() {
  const firstRun = !existsSync(resolve(databaseDir, 'PG_VERSION'));
  if (firstRun) {
    console.log(`[db] Initialising new cluster in ${databaseDir}`);
    await pg.initialise();
  }
  await pg.start();
  if (firstRun) {
    const client = pg.getPgClient();
    await client.connect();
    await client.query(`CREATE DATABASE "${database}" ENCODING 'UTF8' TEMPLATE template0`);
    await client.end();
    console.log(`[db] Created database "${database}"`);
  }
  console.log(`[db] PostgreSQL ready: postgresql://${user}:***@localhost:${port}/${database}`);
  console.log('[db] Press Ctrl+C to stop.');
}

async function shutdown() {
  console.log('\n[db] Stopping PostgreSQL...');
  try {
    await pg.stop();
  } finally {
    process.exit(0);
  }
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

main().catch(async (err) => {
  console.error('[db] Failed to start PostgreSQL:', err);
  try { await pg.stop(); } catch { /* ignore */ }
  process.exit(1);
});
