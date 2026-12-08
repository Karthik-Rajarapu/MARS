/**
 * A throwaway embedded PostgreSQL server (real server binaries) for tests and the local demo server. Never used in
 * production: `embedded-postgres` is a development dependency.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type EmbeddedPostgres from 'embedded-postgres';

export async function freePort(): Promise<number> {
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

/**
 * Loads embedded-postgres without letting it decide the process's exit code. On import it registers
 * async-exit-hook, whose `beforeExit` handler calls `process.exit(0)` and so overwrites a failure code: a test run with
 * failing tests exited 0, in CI too. The hook's `exit` handler is removed with it: once `beforeExit` no longer runs
 * first, `exit` calls the library's shutdown without its callback and throws ("done is not a function"). The caller
 * stops the server itself; the signal handlers stay, so Ctrl+C still shuts PostgreSQL down.
 */
async function loadEmbeddedPostgres(): Promise<typeof EmbeddedPostgres> {
  const beforeExit = new Set(process.listeners('beforeExit'));
  const onExit = new Set(process.listeners('exit'));
  const { default: Server } = await import('embedded-postgres');
  for (const listener of process.listeners('beforeExit')) if (!beforeExit.has(listener)) process.removeListener('beforeExit', listener);
  for (const listener of process.listeners('exit')) if (!onExit.has(listener)) process.removeListener('exit', listener);
  return Server;
}

export interface EmbeddedServer {
  /** postgres://… for the `postgres` database; create others on it. */
  readonly adminUrl: string;
  readonly port: number;
  readonly dataDir: string;
  readonly server: EmbeddedPostgres;
  /** Stops the server (`pg_ctl stop -m fast`) and deletes its data directory. */
  stop(): Promise<void>;
}

/** Starts a fresh server in a new temporary directory, initialised as UTF-8 like Cloud SQL. */
export async function startEmbeddedPostgres(prefix = 'mars-pg-'): Promise<EmbeddedServer> {
  const Server = await loadEmbeddedPostgres();
  const dataDir = await mkdtemp(join(tmpdir(), prefix));
  const port = await freePort();
  const server = new Server({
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
  let stopped = false;
  return {
    adminUrl: `postgres://postgres:postgres@127.0.0.1:${port}/postgres`,
    port,
    dataDir,
    server,
    async stop() {
      if (stopped) return;
      stopped = true;
      // A clean, fast shutdown. (The library's own stop force-kills the process tree on Windows and can hang.)
      await promisify(execFile)(await pgCtlPath(), ['stop', '-D', dataDir, '-m', 'fast', '-w', '-t', '60']).catch(() => undefined);
      const child = (server as unknown as { process?: { exitCode: number | null; once(e: 'exit', f: () => void): void } }).process;
      if (child !== undefined && child.exitCode === null) await new Promise<void>((resolve) => child.once('exit', resolve));
      (server as unknown as { process?: unknown }).process = undefined;
      await rm(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => undefined);
    },
  };
}
