/**
 * Forward-only SQL migrations (D-09 §2). Files `migrations/NNN_name.sql` run in order, each in its own
 * transaction, under an advisory lock so concurrent deploys cannot race. Applied files are recorded with a
 * checksum; editing an applied migration is detected and refused.
 */
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';

export const DEFAULT_MIGRATIONS_DIR = fileURLToPath(new URL('../../migrations', import.meta.url));
const LOCK_KEY = 4_172_026; // arbitrary, constant advisory-lock key for migrations

export interface MigrationFile {
  readonly version: string;
  readonly checksum: string;
  readonly sql: string;
}

export async function readMigrations(dir: string = DEFAULT_MIGRATIONS_DIR): Promise<MigrationFile[]> {
  const names = (await readdir(dir)).filter((n) => /^\d{3}_[a-z0-9_]+\.sql$/.test(n)).sort();
  return Promise.all(
    names.map(async (name) => {
      const sql = (await readFile(join(dir, name), 'utf8')).replace(/\r\n/g, '\n');
      return { version: name.replace(/\.sql$/, ''), checksum: createHash('sha256').update(sql).digest('hex'), sql };
    }),
  );
}

const ENSURE_TABLE = `CREATE TABLE IF NOT EXISTS schema_migrations (
  version text PRIMARY KEY,
  checksum text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
)`;

/** Applies pending migrations; returns the versions applied by this call. */
export async function migrate(pool: pg.Pool, dir?: string): Promise<string[]> {
  const files = await readMigrations(dir);
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    await client.query(ENSURE_TABLE);
    const { rows } = await client.query<{ version: string; checksum: string }>('SELECT version, checksum FROM schema_migrations');
    const applied = new Map(rows.map((r) => [r.version, r.checksum]));
    for (const [version, checksum] of applied) {
      const file = files.find((f) => f.version === version);
      if (file === undefined) throw new Error(`Applied migration ${version} is missing from the migrations directory`);
      if (file.checksum !== checksum) throw new Error(`Applied migration ${version} was modified (checksum mismatch); write a new migration instead`);
    }
    const done: string[] = [];
    for (const file of files) {
      if (applied.has(file.version)) continue;
      await client.query('BEGIN');
      try {
        await client.query(file.sql);
        await client.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)', [file.version, file.checksum]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file.version} failed: ${(error as Error).message}`);
      }
      done.push(file.version);
    }
    return done;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => undefined);
    client.release();
  }
}

/** Readiness: every migration file is applied with a matching checksum. */
export async function pendingMigrations(pool: pg.Pool, dir?: string): Promise<string[]> {
  const files = await readMigrations(dir);
  const exists = await pool.query<{ ok: boolean }>(`SELECT to_regclass('schema_migrations') IS NOT NULL AS ok`);
  if (exists.rows[0]?.ok !== true) return files.map((f) => f.version);
  const { rows } = await pool.query<{ version: string; checksum: string }>('SELECT version, checksum FROM schema_migrations');
  const applied = new Map(rows.map((r) => [r.version, r.checksum]));
  return files.filter((f) => applied.get(f.version) !== f.checksum).map((f) => f.version);
}
