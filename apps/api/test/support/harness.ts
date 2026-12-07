/**
 * Integration-test harness: a fresh, fully migrated PostgreSQL database per test file, the real app,
 * dev-mode tokens and a controllable clock.
 */
import { randomBytes } from 'node:crypto';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import pg from 'pg';
import { buildApp, type AppDeps } from '../../src/app.ts';
import { createDevVerifier, type TokenVerifier } from '../../src/auth/verifier.ts';
import { loadConfig, type Config } from '../../src/config.ts';
import { createDatabase, type DatabaseHandle } from '../../src/db/pool.ts';
import { migrate } from '../../src/db/migrate.ts';

export function adminUrl(): string {
  const url = process.env['MARS_TEST_PG_URL'];
  if (url === undefined || url === '') throw new Error('MARS_TEST_PG_URL is not set; run tests through `npm test` (global setup)');
  return url;
}

export interface TestDatabase {
  readonly url: string;
  readonly handle: DatabaseHandle;
  drop(): Promise<void>;
}

/** Creates an empty database on the test server; `migrated` applies all migrations. */
export async function createTestDatabase(options: { migrated?: boolean } = {}): Promise<TestDatabase> {
  const name = `mars_test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: adminUrl() });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name} TEMPLATE template0 ENCODING 'UTF8'`);
  await admin.end();
  const url = new URL(adminUrl());
  url.pathname = `/${name}`;
  const handle = createDatabase(url.toString(), 10);
  if (options.migrated !== false) await migrate(handle.pool);
  return {
    url: url.toString(),
    handle,
    async drop() {
      await handle.close();
      const c = new pg.Client({ connectionString: adminUrl() });
      await c.connect();
      await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await c.end();
    },
  };
}

/** A clock the test moves explicitly. */
export class TestClock {
  #now: Date;
  constructor(iso: string) {
    this.#now = new Date(iso);
  }
  readonly now = (): Date => new Date(this.#now);
  set(iso: string): void {
    this.#now = new Date(iso);
  }
  advanceDays(days: number): void {
    this.#now = new Date(this.#now.getTime() + days * 86_400_000);
  }
}

export interface TestApp {
  readonly app: FastifyInstance;
  readonly database: TestDatabase;
  readonly clock: TestClock;
  readonly verifier: TokenVerifier;
  readonly config: Config;
  token(subject: string): Promise<string>;
  close(): Promise<void>;
}

/** `env` adds or overrides environment variables for loadConfig (e.g. DEMO_CLOCK). */
export async function createTestApp(options: { clock?: TestClock; database?: TestDatabase; deps?: Partial<AppDeps>; env?: Readonly<Record<string, string>> } = {}): Promise<TestApp> {
  const database = options.database ?? (await createTestDatabase());
  const clock = options.clock ?? new TestClock('2026-10-01T09:00:00Z');
  const config = loadConfig({ NODE_ENV: 'test', AUTH_MODE: 'dev', DATABASE_URL: database.url, ...options.env });
  const verifier = await createDevVerifier();
  const app = await buildApp({ config, database: database.handle, verifier, clock: clock.now, ...options.deps });
  await app.ready();
  return {
    app,
    database,
    clock,
    verifier,
    config,
    token: (subject) => verifier.devIssuer!.mint(subject),
    async close() {
      await app.close();
      if (options.database === undefined) await database.drop();
    },
  };
}

export interface Call {
  readonly status: number;
  readonly body: any;
  readonly response: LightMyRequestResponse;
}

/** Calls the API as the given bearer token. */
export async function call(app: FastifyInstance, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, token: string | null, payload?: unknown, headers: Record<string, string> = {}): Promise<Call> {
  const response = await app.inject({
    method,
    url,
    headers: { ...(token === null ? {} : { authorization: `Bearer ${token}` }), ...headers },
    ...(payload === undefined ? {} : { payload: payload as object }),
  });
  let body: unknown = null;
  try {
    body = response.json();
  } catch {
    body = response.body;
  }
  return { status: response.statusCode, body, response };
}
