/**
 * `npm run demo:server -w apps/api`: a throwaway local server for stage demos and rehearsals (DEPLOYMENT §8).
 * 1. Refuses when NODE_ENV is production.
 * 2. Starts a fresh embedded PostgreSQL server in a new temporary directory and creates the `mars_demo` database.
 * 3. Migrates, ingests the development fixture and then GATE CSE 2027.1, so 2027.1 is the active version (SYL-04).
 * 4. Builds everything (`npm run build` at the repository root).
 * 5. Starts the API serving the built web app with NODE_ENV=development, AUTH_MODE=dev and DEMO_CLOCK=enabled.
 * Ctrl+C stops the API and PostgreSQL and deletes the data directory. Nothing is kept between runs: the demo clock's
 * offset lives in the server's memory, so a restart needs a fresh database anyway.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { GATE_CSE_DEV_FIXTURE } from '../src/reference/ingest.ts';
import { npmInvocation, pasteCommand, suggestBanner, suggestEnv } from './demo-lib.ts';
import { startEmbeddedPostgres, type EmbeddedServer } from './embedded-pg.ts';

export const GATE_CSE_2027_FIXTURE = fileURLToPath(new URL('../reference/gate-cse/gate-cse-2027.1.json', import.meta.url));
const API_DIR = fileURLToPath(new URL('..', import.meta.url));
const ROOT_DIR = fileURLToPath(new URL('../../..', import.meta.url));
const WEB_DIST = fileURLToPath(new URL('../../web/dist', import.meta.url));

if (process.env['NODE_ENV'] === 'production') {
  console.error('demo:server: refusing to run with NODE_ENV=production. It starts a throwaway development server with the demo clock.');
  process.exit(1);
}

const port = process.env['PORT'] ?? '8080';
let pg: EmbeddedServer | null = null;
let api: ChildProcess | null = null;
let stopping = false;

async function shutdown(code: number): Promise<never> {
  if (!stopping) {
    stopping = true;
    console.log('[demo:server] stopping');
    if (api !== null && api.exitCode === null) {
      const child = api;
      child.kill();
      await new Promise((resolve) => child.once('exit', resolve));
    }
    await pg?.stop();
  }
  process.exit(code);
}
process.on('SIGINT', () => void shutdown(0));
process.on('SIGTERM', () => void shutdown(0));

function run(step: string, command: string, args: readonly string[], cwd: string, env: NodeJS.ProcessEnv): Promise<void> | void {
  console.log(`[demo:server] ${step}`);
  // npm is a .cmd script on Windows; npmInvocation avoids shell: true with an args array (DEP0190).
  const how = command === 'npm' ? npmInvocation(process.platform, process.execPath, process.env['npm_execpath'], args) : { command, args: [...args], shell: false };
  const r = spawnSync(how.command, how.args, { cwd, env, stdio: 'inherit', shell: how.shell });
  if (r.status !== 0) {
    console.error(`[demo:server] ${step} failed (exit ${r.status ?? r.signal})`);
    return shutdown(1);
  }
}

try {
  await run('building core, contracts, api and web', 'npm', ['run', 'build'], ROOT_DIR, process.env);
  pg = await startEmbeddedPostgres('mars-demo-pg-');
  await pg.server.createDatabase('mars_demo');
  const databaseUrl = pg.adminUrl.replace(/\/postgres$/, '/mars_demo');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'development',
    AUTH_MODE: 'dev',
    DEMO_CLOCK: 'enabled',
    DATABASE_URL: databaseUrl,
    WEB_DIST_DIR: WEB_DIST,
    HOST: '127.0.0.1',
    PORT: port,
    ...suggestEnv(process.env), // Q-41: SUGGEST_LLM, GEMINI_API_KEY, GEMINI_MODEL, SUGGEST_LLM_TIMEOUT_MS when set
  };
  console.log(`[demo:server] PostgreSQL on 127.0.0.1:${pg.port} (data in ${pg.dataDir}, deleted on exit)`);
  await run('migrating', process.execPath, ['dist/db/migrate-cli.js'], API_DIR, env);
  await run('ingesting the development fixture', process.execPath, ['dist/reference/ingest-cli.js', GATE_CSE_DEV_FIXTURE], API_DIR, env);
  await run('ingesting GATE CSE 2027.1 (the active version)', process.execPath, ['dist/reference/ingest-cli.js', GATE_CSE_2027_FIXTURE], API_DIR, env);

  api = spawn(process.execPath, ['dist/server.js'], { cwd: API_DIR, env, stdio: 'inherit' });
  api.on('exit', (code) => {
    if (!stopping) {
      console.error(`[demo:server] the API exited (${code})`);
      void shutdown(1);
    }
  });
  const url = `http://localhost:${port}`;
  // Paste-ready in the shell this runs in: PowerShell on Windows, POSIX elsewhere.
  const vars = [['NODE_ENV', 'development'], ['DEMO_CLOCK', 'enabled'], ['DATABASE_URL', databaseUrl], ['MARS_URL', url]] as const;
  const shellName = process.platform === 'win32' ? 'PowerShell' : 'a POSIX shell';
  console.log('');
  console.log(`[demo:server] open ${url} (NODE_ENV=development, AUTH_MODE=dev, DEMO_CLOCK=enabled). Ctrl+C stops everything.`);
  console.log(`[demo:server] ${suggestBanner(env)}`);
  console.log(`[demo:server] in another terminal (${shellName}), from the repository root, seed the stage demo:`);
  console.log(`  ${pasteCommand(process.platform, vars, 'npm run demo:seed -w apps/api')}`);
  console.log('[demo:server] or rehearse (on its own fresh demo:server, not the one you seed for the stage):');
  console.log(`  ${pasteCommand(process.platform, vars, 'npm run demo:run -w apps/api')}`);
} catch (error) {
  console.error(`[demo:server] failed: ${(error as Error).stack ?? String(error)}`);
  await shutdown(1);
}
