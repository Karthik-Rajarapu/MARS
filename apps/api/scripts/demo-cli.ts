/** Runs one demo script from the command line: MARS_URL (default http://localhost:8080) and DATABASE_URL. */
import { createDatabase } from '../src/db/pool.ts';
import { DemoStepError, type DemoOptions } from './demo-lib.ts';

export async function runDemoCli(name: string, run: (options: DemoOptions) => Promise<unknown>): Promise<void> {
  const databaseUrl = process.env['DATABASE_URL'];
  if (databaseUrl === undefined || databaseUrl === '') {
    console.error(`${name}: DATABASE_URL is required (the same database the server uses).`);
    process.exitCode = 1;
    return;
  }
  const handle = createDatabase(databaseUrl, 1);
  try {
    await run({ baseUrl: process.env['MARS_URL'] ?? 'http://localhost:8080', db: handle.db, env: process.env, print: (line) => console.log(line) });
  } catch (error) {
    if (error instanceof DemoStepError) console.error(`\nSTOPPED. ${error.message}`);
    else console.error(`\nSTOPPED. ${name} failed: ${(error as Error).stack ?? String(error)}`);
    process.exitCode = 1;
  } finally {
    await handle.close();
  }
}
