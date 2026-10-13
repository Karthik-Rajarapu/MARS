/**
 * Test-run global setup: provides a real PostgreSQL server (D-09 §2: no mocks for transaction guarantees).
 * - If MARS_TEST_PG_URL is set (CI service container), it is used as is.
 * - Otherwise an embedded PostgreSQL server (real server binaries) is started in a temporary directory,
 *   initialised as UTF-8 like Cloud SQL, and stopped cleanly with `pg_ctl stop -m fast` afterwards.
 * Test files create their own databases on this server.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import EmbeddedPostgres from 'embedded-postgres';

let server: EmbeddedPostgres | null = null;
let dataDir: string | null = null;

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const address = s.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      s.close(() => resolve(port));
    });
  });
}

/** The platform binaries package that embedded-postgres installed (e.g. @embedded-postgres/windows-x64). */
async function pgCtlPath(): Promise<string> {
  const os = process.platform === 'win32' ? 'windows' : process.platform;
  const binaries = (await import(`@embedded-postgres/${os}-${process.arch}`)) as { pg_ctl: string };
  return binaries.pg_ctl;
}

export async function globalSetup(): Promise<void> {
  if (process.env['MARS_TEST_PG_URL']) return;
  dataDir = await mkdtemp(join(tmpdir(), 'mars-pg-'));
  const port = await freePort();
  server = new EmbeddedPostgres({
    databaseDir: dataDir,
    port,
    user: 'postgres',
    password: 'postgres',
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => undefined,
  });
  await server.initialise();
  await server.start();
  process.env['MARS_TEST_PG_URL'] = `postgres://postgres:postgres@127.0.0.1:${port}/postgres`;
}

export async function globalTeardown(): Promise<void> {
  if (server === null || dataDir === null) return;
  // A clean, fast shutdown. (The library's own stop force-kills the process tree on Windows and can hang.)
  await promisify(execFile)(await pgCtlPath(), ['stop', '-D', dataDir, '-m', 'fast', '-w', '-t', '60']);
  const child = (server as unknown as { process?: { exitCode: number | null; once(e: 'exit', f: () => void): void } }).process;
  if (child !== undefined && child.exitCode === null) await new Promise<void>((resolve) => child.once('exit', resolve));
  (server as unknown as { process?: unknown }).process = undefined;
  await rm(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => undefined);
}
