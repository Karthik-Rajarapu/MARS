/**
 * The API test command must exit non-zero when a test fails (CI correctness). embedded-postgres registers an
 * exit hook that called process.exit(0) and hid failures; see test/support/global-setup.ts.
 * Each case runs a copy of the `npm test` command (same global setup and flags) on a throwaway test file
 * written to a temporary directory, so the deliberately failing test is never part of the suite or the repo.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const API_DIR = fileURLToPath(new URL('..', import.meta.url));
const GLOBAL_SETUP = fileURLToPath(new URL('./support/global-setup.ts', import.meta.url));

// One test that passes only if the global setup provided a server URL, and one that fails on purpose.
const FAILING = `import { it } from 'node:test';
import assert from 'node:assert/strict';
it('has a server URL from the global setup', () => assert.ok(process.env.MARS_TEST_PG_URL));
it('fails on purpose', () => assert.equal(1, 2));
`;
const PASSING = `import { it } from 'node:test';
it('passes', () => {});
`;

interface Run {
  readonly code: number | null;
  readonly output: string;
}

/** `node --test` exactly as package.json runs it, on one file; MARS_TEST_PG_URL set to `pgUrl` or removed. */
function runTests(file: string, pgUrl: string | null): Promise<Run> {
  const env = { ...process.env };
  delete env['MARS_TEST_PG_URL']; // the outer run's server must not leak into the "unset" case
  delete env['NODE_TEST_CONTEXT']; // otherwise the nested runner refuses to run files ("called recursively")
  if (pgUrl !== null) env['MARS_TEST_PG_URL'] = pgUrl;
  const args = ['--test', `--test-global-setup=${GLOBAL_SETUP}`, '--test-concurrency=4', '--test-reporter=spec', file];
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: API_DIR, env });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, output }));
  });
}

describe('the API test command exits non-zero on failure (CI correctness)', { timeout: 180_000 }, () => {
  let dir: string;
  let failing: string;
  let passing: string;

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), 'mars-exit-code-'));
    failing = join(dir, 'failing.test.mjs');
    passing = join(dir, 'passing.test.mjs');
    await writeFile(failing, FAILING);
    await writeFile(passing, PASSING);
  });
  after(async () => rm(dir, { recursive: true, force: true }));

  it('MARS_TEST_PG_URL set (CI): a failing test exits 1', async () => {
    const run = await runTests(failing, 'postgres://unused@127.0.0.1:1/unused');
    assert.match(run.output, /ℹ pass 1/);
    assert.match(run.output, /ℹ fail 1/);
    assert.equal(run.code, 1, run.output);
  });

  it('MARS_TEST_PG_URL set (CI): a passing run still exits 0', async () => {
    const run = await runTests(passing, 'postgres://unused@127.0.0.1:1/unused');
    assert.equal(run.code, 0, run.output);
  });

  it('MARS_TEST_PG_URL unset (embedded PostgreSQL started and stopped): a failing test exits 1', async () => {
    const run = await runTests(failing, null);
    assert.match(run.output, /ℹ pass 1/, 'the embedded server URL was provided');
    assert.match(run.output, /ℹ fail 1/);
    assert.equal(run.code, 1, run.output);
  });

  it('MARS_TEST_PG_URL unset: a passing run exits 0 and shuts down cleanly', async () => {
    const run = await runTests(passing, null);
    assert.doesNotMatch(run.output, /TypeError|Error:/, 'no error from the library exit hooks');
    assert.equal(run.code, 0, run.output);
  });
});
