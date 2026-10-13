/** PostgreSQL access through Kysely and node-postgres (D-09). */
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { Database } from './schema.ts';

// DATE columns are local calendar dates (A-01). Keep them as 'YYYY-MM-DD' strings; never let the driver
// turn them into JavaScript Date objects in the server's timezone.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);
// int8 (counts, sequences) as numbers: values here stay far below 2^53.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));

export interface DatabaseHandle {
  readonly db: Kysely<Database>;
  readonly pool: pg.Pool;
  close(): Promise<void>;
}

export function createDatabase(connectionString: string, max: number, onIdleError: (error: Error) => void = () => undefined): DatabaseHandle {
  const pool = new pg.Pool({ connectionString, max, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000 });
  // An idle connection can be terminated by the server (restart, failover). Without this listener node-postgres
  // raises it as an unhandled error and the process exits; with it, the pool simply discards that connection.
  pool.on('error', onIdleError);
  const db = new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
  return {
    db,
    pool,
    close: () => db.destroy(),
  };
}
