/** `npm run ingest [fixture.json]`: loads a reference-data fixture (default: the GATE CSE development subset). */
import { createDatabase } from '../db/pool.ts';
import { GATE_CSE_DEV_FIXTURE, ingestFixture, readFixture } from './ingest.ts';

const url = process.env['DATABASE_URL'];
if (url === undefined || url === '') {
  console.error('DATABASE_URL is required');
  process.exit(1);
}
const path = process.argv[2] ?? GATE_CSE_DEV_FIXTURE;
const handle = createDatabase(url, 1);
try {
  const fixture = await readFixture(path);
  const outcome = await ingestFixture(handle.db, fixture);
  console.log(JSON.stringify({ msg: 'reference data', syllabusVersion: fixture.syllabusVersion.id, outcome }));
} catch (error) {
  console.error(JSON.stringify({ msg: 'ingestion failed', error: (error as Error).message }));
  process.exitCode = 1;
} finally {
  await handle.close();
}
