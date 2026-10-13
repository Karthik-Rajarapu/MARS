/** `npm run migrate`: applies pending migrations to DATABASE_URL (a release step, D-09 §2). */
import { createDatabase } from './pool.ts';
import { migrate } from './migrate.ts';

const url = process.env['DATABASE_URL'];
if (url === undefined || url === '') {
  console.error('DATABASE_URL is required');
  process.exit(1);
}
const handle = createDatabase(url, 1);
try {
  const applied = await migrate(handle.pool);
  console.log(JSON.stringify({ msg: 'migrations applied', applied }));
} catch (error) {
  console.error(JSON.stringify({ msg: 'migration failed', error: (error as Error).message }));
  process.exitCode = 1;
} finally {
  await handle.close();
}
