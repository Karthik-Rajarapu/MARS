/**
 * The stage-demo scripts (scripts/demo-lib.ts) against a listening test server on real PostgreSQL. The demo clock
 * sits on the test clock, so days open and close through the day ledger as for any student (DEBT-01, A-01).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { DemoStepError, EXIT_SUBJECT, GATE_CSE_2027_FIXTURE, npmInvocation, pasteCommand, rehearseDemo, SEED_SUBJECT, seedDemo, studentCount } from '../scripts/demo-lib.ts';
import { ingestFixture, readFixture } from '../src/reference/ingest.ts';
import { verifyJourney } from '../src/services/replay.ts';
import { call, type TestApp } from './support/harness.ts';
import { enrol, journeyIdOf, setup } from './support/workflow.ts';

const DEMO_ENV = { NODE_ENV: 'development', DEMO_CLOCK: 'enabled' } as const;

/** A test app with the demo clock, listening on a free local port. */
async function demoServer(): Promise<{ t: TestApp; baseUrl: string }> {
  const t = await setup({ env: { DEMO_CLOCK: 'enabled' } });
  // As demo:server: the development fixture, then GATE CSE 2027.1, which becomes the active version (SYL-04).
  await ingestFixture(t.database.handle.db, await readFixture(GATE_CSE_2027_FIXTURE));
  await t.app.listen({ host: '127.0.0.1', port: 0 });
  return { t, baseUrl: `http://127.0.0.1:${(t.app.server.address() as AddressInfo).port}` };
}

function collector(): { lines: string[]; print: (line: string) => void } {
  const lines: string[] = [];
  return { lines, print: (line) => lines.push(line) };
}

describe('demo:seed (DEBT-01, A-01)', () => {
  it('refuses in production and without DEMO_CLOCK=enabled, and writes nothing', async () => {
    const { t, baseUrl } = await demoServer();
    try {
      const db = t.database.handle.db;
      for (const env of [{ NODE_ENV: 'production', DEMO_CLOCK: 'enabled' }, { NODE_ENV: 'production' }, { NODE_ENV: 'development' }]) {
        const out = collector();
        await assert.rejects(seedDemo({ baseUrl, db, env, print: out.print }), (error: unknown) => {
          assert.ok(error instanceof DemoStepError);
          assert.match(error.message, env.NODE_ENV === 'production' ? /NODE_ENV is production/ : /DEMO_CLOCK is not enabled/);
          return true;
        });
        assert.deepEqual(out.lines, []);
      }
      assert.equal(await studentCount(db), 0);
    } finally {
      await t.close();
    }
  });

  it('refuses on a database that already has a student, and adds nothing', async () => {
    const { t, baseUrl } = await demoServer();
    try {
      const db = t.database.handle.db;
      await enrol(t, 'asha');
      await assert.rejects(seedDemo({ baseUrl, db, env: DEMO_ENV, print: () => undefined }), /already has 1 student/);
      assert.equal(await studentCount(db), 1);
    } finally {
      await t.close();
    }
  });

  it('seeds exit-demo to the eve of its Day-21 review (following nextReviewOn) and demo on that day; clean replays (EXIT-01)', async () => {
    const { t, baseUrl } = await demoServer();
    try {
      const db = t.database.handle.db;
      const out = collector();
      const outcome = await seedDemo({ baseUrl, db, env: DEMO_ENV, print: out.print });
      assert.deepEqual(outcome, { today: '2026-10-21', exitReviewOn: '2026-10-22' });
      const text = out.lines.join('\n');
      const expected = [
        /Logged only Asymptotic notation and recurrences on 2026-10-01 \(Day 0\)\. First review: 2026-10-02\./,
        /today is 2026-10-02, Day 1 of the journey/,
        /Review quiz: 3 questions \(3 × L1\), every answer correct\. 3 of 3 correct\. Mastery 0 → 1\./,
        /today is 2026-10-04, Day 3 of the journey/,
        /Mastery 1 → 2\./,
        /today is 2026-10-08, Day 7 of the journey/,
        /Review quiz: 10 questions \(5 × L3, 2 × L2, 3 × L1\), every answer correct\. 10 of 10 correct\. Mastery 2 → 3\./,
        // A blank line separates the two students' sections.
        /Demo clock moved forward 13 days \(to the day before the Day-21 review\): today is 2026-10-21, Day 20 of the journey\.\n\n"demo": the main student\./,
        /Signed in as "demo"/,
        /Nothing logged\./,
        /Seeded\. Students: "exit-demo" and "demo"\. The demo clock is on 2026-10-21\./,
        /Pressing "Next day" moves the shared clock to 2026-10-22:/,
        /- "exit-demo": Day 21\. Its review of Asymptotic notation and recurrences is due; passing it locks the unit in and it leaves the review queue\./,
        /- "demo": Day 1\. Nothing is due, because nothing is logged/,
      ];
      let from = 0;
      for (const pattern of expected) {
        const match = pattern.exec(text.slice(from));
        assert.ok(match, `expected ${pattern} after position ${from} in:\n${text}`);
        from += match.index + match[0].length;
      }
      assert.equal(await studentCount(db), 2);
      for (const subject of [EXIT_SUBJECT, SEED_SUBJECT]) {
        const token = await t.token(`dev|${subject}`);
        assert.deepEqual((await verifyJourney(db, await journeyIdOf(t, token))).mismatches, [], subject);
        const me = await call(t.app, 'GET', '/api/me', token);
        assert.equal(me.body.journey.syllabusVersionId, 'gate-cse-2027.1', `${subject} is on GATE CSE 2027.1`);
      }
      // "demo" has nothing logged; "exit-demo" has nothing due today and its unit at L3.
      const exitDashboard = await call(t.app, 'GET', '/api/journey/dashboard', await t.token(`dev|${EXIT_SUBJECT}`));
      assert.equal(exitDashboard.body.nextReviewOn, '2026-10-22');
      assert.deepEqual(exitDashboard.body.units.map((u: { masteryLevel: number; status: string }) => [u.masteryLevel, u.status]), [[3, 'active']]);
      const mainDashboard = await call(t.app, 'GET', '/api/journey/dashboard', await t.token(`dev|${SEED_SUBJECT}`));
      assert.deepEqual(mainDashboard.body.units, []);
    } finally {
      await t.close();
    }
  });
});

describe('demo:run (DEBT-01, A-01, RDY-03, EXIT-01, EXIT-02)', () => {
  it('runs all six steps against a test server and every expected output matches', async () => {
    const { t, baseUrl } = await demoServer();
    try {
      const out = collector();
      await rehearseDemo({ baseUrl, db: t.database.handle.db, env: DEMO_ENV, print: out.print });
      const text = out.lines.join('\n');
      const expected = [
        // Step 1: logging never moves readiness (invariant 1).
        /Step 1: Log learning\. Readiness does not move\./,
        /Today is 2026-10-01, Day 0\. Readiness before logging: not yet assessed\./,
        /Readiness after logging: not yet assessed\. Logging is not evidence, so readiness did not move\./,
        // Step 2: Day 1 review, all correct.
        /today is 2026-10-02, Day 1 of the journey/,
        /Next action \(take_primary_quiz\)/,
        /Result: 16 of 16 correct\. Score 100%\.\n {2}Qualifying: yes\. Cleared: today's required review\./,
        // Q-51: 8 of the 11 units get their 2 L1 questions; 3 are carried forward, so the next review is tomorrow.
        /Next action \(log_learning\): "Today's review is done\. 3 topics didn't fit and are first in line tomorrow\."/,
        /Next review: 2026-10-03\./,
        // Step 3: below 35% on Day 2 (the 3 carried units' review), then midnight turns the open review into one backlog
        // item (DEBT-01).
        /today is 2026-10-03, Day 2 of the journey/,
        /Built today's review quiz: 9 questions/,
        /Result: 0 of 9 correct\. Score 0%\.\n {2}Qualifying: no\. Cleared: nothing\./,
        /Next action \(required_not_cleared\)/,
        /Backlog before midnight: 0 items\./,
        /today is 2026-10-04, Day 3 of the journey/,
        /Backlog: the review of 2026-10-03 \(3 units\) is waiting\. Logging is still open\./,
        // Day 2's units carry forward into Day 3's review, which comes first (DEBT-02); the backlog stays visible.
        /Next action \(take_primary_quiz\)/,
        // Step 4: components per chapter. Algorithms and CN have PYQs on 2027.1 but the demo student has answered none, so P and X
        // show "answered yet" labels and no number, never 0% (Q-46); chapters without evidence are not assessed.
        /Overall readiness: \d+%\./,
        /Programming and Data Structures: not yet assessed\./,
        /Algorithms: readiness \d+%, coverage \d+%/,
        /Retention \d+% · Mastery \d+% · Quiz accuracy \d+% · PYQ Performance: No PYQs answered yet · Exam-level performance: No exam-level questions answered yet/,
        /Computer Networks: readiness \d+%, coverage \d+%/,
        // Step 5: replay.
        /stored events and compared every derived state: 0 mismatches\./,
        // Step 6: the Day-21 exit, following nextReviewOn, then "Next day" and the exit review (EXIT-01, EXIT-02).
        /Step 6: The Day-21 exit\./,
        /Signed in as "demo-exit-rehearsal"/,
        /Mastery 0 → 1\./,
        /Mastery 1 → 2\./,
        /Mastery 2 → 3\./,
        /\(to the day before the Day-21 review\): today is 2026-10-24, Day 20 of the journey\./,
        /"Next day":\n {2}Demo clock moved forward 1 day \(the stage button\): today is 2026-10-25, Day 21 of the journey\./,
        /Review quiz: 5 questions \(5 × L4\), every answer correct\. 5 of 5 correct\. Mastery 3 → 4\./,
        /Result page: "Retention locked in for Asymptotic notation and recurrences: you've proven it at exam level\. MARS won't quiz you on it again\."/,
        /Dashboard: Everything you've logged is locked in\. Log new learning to start its reviews\./,
        /Next action \(log_learning\)/,
        /Replay: rebuilt the journey from its \d+ stored events: 0 mismatches\./,
        /Rehearsal complete\./,
      ];
      let from = 0;
      for (const pattern of expected) {
        const match = pattern.exec(text.slice(from));
        assert.ok(match, `expected ${pattern} after position ${from} in:\n${text}`);
        from += match.index + match[0].length;
      }
    } finally {
      await t.close();
    }
  });

  it('stops at the first unexpected response and names the step', async () => {
    const { t, baseUrl } = await demoServer();
    try {
      await rehearseDemo({ baseUrl, db: t.database.handle.db, env: DEMO_ENV, print: () => undefined });
      // A second run finds its student already registered: Step 1 fails with what came back.
      await assert.rejects(rehearseDemo({ baseUrl, db: t.database.handle.db, env: DEMO_ENV, print: () => undefined }), (error: unknown) => {
        assert.ok(error instanceof DemoStepError);
        assert.equal(error.step, 'Step 1');
        assert.match(error.message, /^Step 1 failed: expected no student called "demo-rehearsal" yet .*got \{"status":200/);
        return true;
      });
    } finally {
      await t.close();
    }
  });

  it('stops at Step 2 when the server has no demo clock (404)', async () => {
    const t = await setup();
    await ingestFixture(t.database.handle.db, await readFixture(GATE_CSE_2027_FIXTURE));
    await t.app.listen({ host: '127.0.0.1', port: 0 });
    try {
      const baseUrl = `http://127.0.0.1:${(t.app.server.address() as AddressInfo).port}`;
      const out = collector();
      await assert.rejects(rehearseDemo({ baseUrl, db: t.database.handle.db, env: DEMO_ENV, print: out.print }), /^DemoStepError: Step 2 failed: expected HTTP 200 from POST \/api\/dev\/clock\/advance \(the server has no demo routes/);
      assert.ok(out.lines.some((l) => l.startsWith('Step 2:')));
    } finally {
      await t.close();
    }
  });
});

describe('demo:server output', () => {
  const vars = [['NODE_ENV', 'development'], ['DEMO_CLOCK', 'enabled'], ['DATABASE_URL', 'postgres://postgres:pw@127.0.0.1:5433/mars_demo'], ['MARS_URL', 'http://localhost:8080']] as const;

  it('prints the commands in PowerShell syntax on Windows', () => {
    assert.equal(
      pasteCommand('win32', vars, 'npm run demo:seed -w apps/api'),
      "$env:NODE_ENV='development'; $env:DEMO_CLOCK='enabled'; $env:DATABASE_URL='postgres://postgres:pw@127.0.0.1:5433/mars_demo'; $env:MARS_URL='http://localhost:8080'; npm run demo:seed -w apps/api",
    );
    assert.equal(pasteCommand('win32', [['X', "it's"]], 'cmd'), "$env:X='it''s'; cmd");
  });

  it('prints the commands in POSIX syntax elsewhere', () => {
    for (const platform of ['linux', 'darwin'] as const) {
      assert.equal(
        pasteCommand(platform, vars, 'npm run demo:run -w apps/api'),
        'NODE_ENV=development DEMO_CLOCK=enabled DATABASE_URL=postgres://postgres:pw@127.0.0.1:5433/mars_demo MARS_URL=http://localhost:8080 npm run demo:run -w apps/api',
      );
    }
    assert.equal(pasteCommand('linux', [['X', "a b'c"]], 'cmd'), "X='a b'\\''c' cmd");
  });

  it('starts npm without shell: true plus an args array (DEP0190)', () => {
    assert.deepEqual(npmInvocation('win32', 'C:/node/node.exe', 'C:/node/node_modules/npm/bin/npm-cli.js', ['run', 'build']), {
      command: 'C:/node/node.exe',
      args: ['C:/node/node_modules/npm/bin/npm-cli.js', 'run', 'build'],
      shell: false,
    });
    assert.deepEqual(npmInvocation('win32', 'node', undefined, ['run', 'build']), { command: 'npm run build', args: [], shell: true });
    assert.deepEqual(npmInvocation('linux', 'node', undefined, ['run', 'build']), { command: 'npm', args: ['run', 'build'], shell: false });
  });
});
