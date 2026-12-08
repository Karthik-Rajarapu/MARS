/**
 * The stage-demo scripts (scripts/demo-lib.ts) against a listening test server on real PostgreSQL. The demo clock
 * sits on the test clock, so days open and close through the day ledger as for any student (DEBT-01, A-01).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { DemoStepError, rehearseDemo, SEED_SUBJECT, seedDemo, studentCount } from '../scripts/demo-lib.ts';
import { verifyJourney } from '../src/services/replay.ts';
import type { TestApp } from './support/harness.ts';
import { enrol, journeyIdOf, setup } from './support/workflow.ts';

const DEMO_ENV = { NODE_ENV: 'development', DEMO_CLOCK: 'enabled' } as const;

/** A test app with the demo clock, listening on a free local port. */
async function demoServer(): Promise<{ t: TestApp; baseUrl: string }> {
  const t = await setup({ env: { DEMO_CLOCK: 'enabled' } });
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

  it('seeds one student on a fresh database: Day 0 logs, the Day 1 quiz with a fixed score, a clean replay', async () => {
    const { t, baseUrl } = await demoServer();
    try {
      const db = t.database.handle.db;
      const out = collector();
      const outcome = await seedDemo({ baseUrl, db, env: DEMO_ENV, print: out.print });
      // questions 1, 3, 5, … correct of the deterministic qs-1 selection (D-26): the score printed on stage.
      assert.deepEqual(outcome, { score: 8 / 15, qualifying: true });
      const text = out.lines.join('\n');
      assert.match(text, /Logged 4 Computer Networks units on 2026-10-01/);
      assert.match(text, /Logged 7 Algorithms units on 2026-10-01/);
      assert.match(text, /today is 2026-10-02, Day 1 of the journey/);
      // Every Day 1 question is worth 1 point, so, as on the result page, there is no points line.
      assert.match(text, /Result: 8 of 15 correct\. Score 53%\.\n {2}Qualifying: yes\. Cleared: today's required review\./);
      assert.equal(await studentCount(db), 1);
      const token = await t.token(`dev|${SEED_SUBJECT}`);
      assert.deepEqual((await verifyJourney(db, await journeyIdOf(t, token))).mismatches, []);
    } finally {
      await t.close();
    }
  });
});

describe('demo:run (DEBT-01, A-01, RDY-03, Q-36)', () => {
  it('runs all five steps against a test server and every expected output matches', async () => {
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
        /Result: 15 of 15 correct\. Score 100%\.\n {2}Qualifying: yes\. Cleared: today's required review\./,
        /Next action \(log_learning\)/,
        /Next review: 2026-10-04\./,
        // Step 3: below 35% on Day 3, then midnight turns the open review into one backlog item (DEBT-01).
        /today is 2026-10-04, Day 3 of the journey/,
        /Result: 0 of 11 correct\. Score 0% · 0 of 15 points\. Points weight harder questions: level 1 = 1 point, level 2 = 2 points\.\n {2}Qualifying: no\. Cleared: nothing\./,
        /Next action \(required_not_cleared\)/,
        /Backlog before midnight: 0 items\./,
        /today is 2026-10-05, Day 4 of the journey/,
        /Backlog: the review of 2026-10-04 \(\d+ units?\) is waiting\. Logging is still open\./,
        // Day 3's units carry forward into Day 4's review, which comes first (DEBT-02); the backlog stays visible.
        /Next action \(take_primary_quiz\)/,
        // Step 4: components per chapter; no PYQs or exam-level questions in the fixture, so labels, never 0% (Q-36).
        /Overall readiness: \d+%\./,
        /Algorithms: readiness \d+%, coverage \d+%/,
        /Computer Networks: readiness \d+%, coverage \d+%/,
        /Retention \d+% · Mastery \d+% · Quiz accuracy \d+% · PYQ Performance: No PYQs yet · Exam-level performance: No exam-level questions yet/,
        // Step 5: replay.
        /stored events and compared every derived state: 0 mismatches\./,
        /Rehearsal complete\./,
      ];
      let from = 0;
      for (const pattern of expected) {
        const match = pattern.exec(text.slice(from));
        assert.ok(match, `expected ${pattern} after position ${from} in:\n${text}`);
        from += match.index + match[0].length;
      }
      assert.doesNotMatch(text, /PYQ Performance 0%|Exam-level performance 0%/);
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
