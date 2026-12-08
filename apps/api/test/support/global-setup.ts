/**
 * Test-run global setup: provides a real PostgreSQL server (D-09 §2: no mocks for transaction guarantees).
 * - If MARS_TEST_PG_URL is set (CI service container), it is used as is.
 * - Otherwise an embedded PostgreSQL server (real server binaries) is started in a temporary directory,
 *   initialised as UTF-8 like Cloud SQL, and stopped cleanly with `pg_ctl stop -m fast` afterwards
 *   (scripts/embedded-pg.ts, shared with `npm run demo:server`).
 * Test files create their own databases on this server.
 */
import type { EmbeddedServer } from '../../scripts/embedded-pg.ts';

let embedded: EmbeddedServer | null = null;

export async function globalSetup(): Promise<void> {
  if (process.env['MARS_TEST_PG_URL']) return; // an external server (CI): embedded-postgres is never loaded
  const { startEmbeddedPostgres } = await import('../../scripts/embedded-pg.ts');
  embedded = await startEmbeddedPostgres();
  process.env['MARS_TEST_PG_URL'] = embedded.adminUrl;
}

export async function globalTeardown(): Promise<void> {
  await embedded?.stop();
  embedded = null;
}
