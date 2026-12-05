/**
 * Days, revision debt and the lock through the API on real PostgreSQL: missed days create debt (DEBT-01),
 * three items lock Exam Prep logging (DEBT-04), only a qualifying unlock-capable quiz releases it (DEBT-05),
 * the day boundary follows the student's timezone (A-01, D-27 §2), and exited LUs never return (EXIT-02, Q-31).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { QuizView } from '@mars/contracts';
import { ingestFixture } from '../src/reference/ingest.ts';
import { verifyJourney } from '../src/services/replay.ts';
import { call, createTestDatabase, type TestApp } from './support/harness.ts';
import { buildQuiz, dashboard, enrol, FIXTURE, journeyIdOf, logUnits, middayOf, QUESTION_UNITS, setup, submit, takeQuiz } from './support/workflow.ts';

const HASH = 'lu.alg.hashing';
const DP = 'lu.alg.dynamic-programming';
const MST = 'lu.alg.mst';

/** 23:50 local (Asia/Kolkata) on DAY0 + n: a quiz built now belongs to that day. */
function lateEveningOf(dayOffset: number): string {
  return new Date(Date.parse(middayOf(dayOffset)) + (9 * 60 + 20) * 60_000).toISOString();
}
/** 00:10 local on DAY0 + n + 1: twenty minutes after `lateEveningOf(n)`, across local midnight. */
function justAfterMidnightOf(dayOffset: number): string {
  return new Date(Date.parse(middayOf(dayOffset)) + (9 * 60 + 40) * 60_000).toISOString();
}

/** Everything a submission may write, to prove a retry or a failure adds nothing. */
async function factCounts(t: TestApp) {
  const db = t.database.handle.db;
  const count = async (table: 'quiz' | 'quiz_submission' | 'quiz_response' | 'readiness_snapshot') =>
    (await t.database.handle.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]!.n;
  return {
    quizzes: await count('quiz'),
    submissions: await count('quiz_submission'),
    responses: await count('quiz_response'),
    snapshots: await count('readiness_snapshot'),
    debt: await db.selectFrom('debt_state').select(['state', 'as_of_event_seq']).execute(),
    lus: await db.selectFrom('lu_state').select(['learning_unit_id', 'state']).orderBy('learning_unit_id').execute(),
  };
}

describe('missed days, the debt lock and unlocking (DEBT-01, DEBT-04, DEBT-05)', () => {
  it('three missed required days lock logging; a failing quiz keeps it; a qualifying debt-clearing quiz releases it', async () => {
    const t = await setup();
    try {
      const token = await enrol(t, 'gita');
      await logUnits(t, token, [HASH]);

      // Days 1, 2 and 3 pass with the review due and no quiz.
      t.clock.set(middayOf(4));
      let d = await dashboard(t, token);
      assert.equal(d.debt.outstanding, 3);
      assert.deepEqual(d.debt.items.map((i: { requiredOn: string }) => i.requiredOn), ['2026-10-02', '2026-10-03', '2026-10-04']);
      assert.equal(d.debt.locked, true);
      assert.equal(d.nextAction.kind, 'take_primary_quiz', "today's quiz is the most useful action and can also unlock");

      const blocked = await logUnits(t, token, [DP]);
      assert.equal(blocked.status, 423);
      assert.equal(blocked.body.error, 'debt_lock');

      // A failing debt-clearing quiz is evidence but clears nothing and does not unlock (CMP-03).
      const failing = await takeQuiz(t, token, 'debt_clearing', 'wrong');
      assert.equal(failing.result.qualifying, false);
      assert.equal(failing.result.cleared, null);
      assert.equal(failing.result.debtNoEffect, 'not_qualifying');
      assert.equal(failing.result.locked, true);
      assert.ok(failing.result.units.length > 0, 'its answered responses still count as evidence');

      // A qualifying debt-clearing quiz clears the oldest item and unlocks (A-15: it was issued for that item).
      const clearing = await takeQuiz(t, token, 'debt_clearing', 'correct');
      assert.equal(clearing.result.qualifying, true);
      assert.equal(clearing.result.cleared, 'debt_item');
      assert.equal(clearing.result.lockReleased, true);
      assert.equal(clearing.result.debtOutstanding, 2);
      assert.equal((await logUnits(t, token, [DP])).status, 200, 'logging is available again');

      // Below 35% on today's primary: evidence, nothing cleared (CMP-03); no retry is offered (D-27).
      const primary = await takeQuiz(t, token, 'primary', 'wrong');
      assert.equal(primary.result.qualifying, false);
      assert.equal(primary.result.cleared, null);
      const retry = await buildQuiz(t, token, 'primary');
      assert.equal(retry.status, 409);
      assert.equal(retry.body.error, 'primary_already_submitted');

      // Day 4 closes without a qualifying attempt: a new item, and the lock re-engages at ≥ 3 (DEBT-05).
      t.clock.set(middayOf(5));
      d = await dashboard(t, token);
      assert.equal(d.debt.outstanding, 3);
      assert.equal(d.debt.locked, true);

      assert.deepEqual((await verifyJourney(t.database.handle.db, await journeyIdOf(t, token))).mismatches, []);
    } finally {
      await t.close();
    }
  });

  it("a qualifying primary quiz unlocks without reducing the count (DEBT-05, Q-13)", async () => {
    const t = await setup();
    try {
      const token = await enrol(t, 'hari');
      await logUnits(t, token, [MST]);
      t.clock.set(middayOf(4));
      assert.equal((await dashboard(t, token)).debt.locked, true);
      const { result } = await takeQuiz(t, token, 'primary', 'correct');
      assert.equal(result.cleared, 'required_assessment');
      assert.equal(result.lockReleased, true);
      assert.equal(result.debtOutstanding, 3);
      assert.equal(result.locked, false);
      assert.equal((await logUnits(t, token, [HASH])).status, 200);
    } finally {
      await t.close();
    }
  });
});

describe("a primary quiz below 35% never reads as 'up to date' (DASH-01, DEBT-01)", () => {
  it("Day 1's failed primary is required_not_cleared on the dashboard and becomes Day 1's debt item at midnight", async () => {
    const t = await setup();
    try {
      // Day 0: one unit, first review on Day 1 (SCH-01).
      const token = await enrol(t, 'kiran');
      assert.equal((await logUnits(t, token, [HASH])).status, 200);

      // Day 1: the review is required; the primary quiz scores below 35% (CMP-03) and clears nothing.
      t.clock.set(middayOf(1));
      let d = await dashboard(t, token);
      const day1 = d.today;
      assert.equal(d.nextAction.kind, 'take_primary_quiz');
      const { result } = await takeQuiz(t, token, 'primary', 'wrong');
      assert.equal(result.qualifying, false);
      assert.equal(result.cleared, null);

      // Still Day 1: the required assessment is open and no retry is offered (D-27 §2).
      d = await dashboard(t, token);
      assert.equal(d.requiredToday.resolved, false);
      assert.equal(d.requiredToday.primarySubmitted, true);
      assert.equal(d.nextAction.kind, 'required_not_cleared');
      assert.doesNotMatch(d.nextAction.message, /up to date|done for today/i);
      assert.equal(d.debt.outstanding, 0, 'the item is created when the day closes, not before');

      // Day 2: Day 1 closed without a qualifying attempt, so it is exactly one debt item (DEBT-01).
      t.clock.set(middayOf(2));
      d = await dashboard(t, token);
      assert.deepEqual(d.debt.items.map((i: { requiredOn: string }) => i.requiredOn), [day1]);
      assert.notEqual(d.nextAction.kind, 'log_learning');

      assert.deepEqual((await verifyJourney(t.database.handle.db, await journeyIdOf(t, token))).mismatches, []);
    } finally {
      await t.close();
    }
  });
});

describe('the local day boundary (A-01, D-27 §2)', () => {
  it('a quiz built before local midnight and submitted after counts as evidence but resolves nothing', async () => {
    const t = await setup();
    try {
      const token = await enrol(t, 'ira');
      await logUnits(t, token, [HASH]);
      t.clock.set('2026-10-02T18:20:00Z'); // 23:50 on Day 1 in Asia/Kolkata
      const quiz: QuizView = (await buildQuiz(t, token, 'primary')).body;
      assert.equal(quiz.plannedOn, '2026-10-02');
      t.clock.set('2026-10-02T18:40:00Z'); // 00:10 on Day 2
      const r = await submit(t, token, quiz, 'correct');
      assert.equal(r.status, 200);
      assert.equal(r.body.submittedOn, '2026-10-03');
      assert.equal(r.body.cleared, null);
      assert.equal(r.body.debtNoEffect, 'no_target');
      assert.ok(r.body.units.length > 0 && r.body.units[0].retentionAfter !== null, 'evidence applied');
      const d = await dashboard(t, token);
      assert.equal(d.debt.outstanding, 1, 'Day 1 closed without a qualifying attempt');
      assert.deepEqual((await verifyJourney(t.database.handle.db, await journeyIdOf(t, token))).mismatches, []);
    } finally {
      await t.close();
    }
  });

  it("a late primary quiz belongs to the day it was built and does not block the new day's primary (D-26 §2)", async () => {
    const t = await setup();
    try {
      const token = await enrol(t, 'jaya');
      await logUnits(t, token, [HASH]);
      t.clock.set(lateEveningOf(1)); // 23:50 on Day 1 (2026-10-02)
      const late: QuizView = (await buildQuiz(t, token, 'primary')).body;
      assert.equal(late.plannedOn, '2026-10-02');
      t.clock.set(justAfterMidnightOf(1)); // 00:10 on Day 2 (2026-10-03)
      const r = await submit(t, token, late, 'correct');
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.submittedOn, '2026-10-03');
      assert.equal(r.body.cleared, null, 'Day 1 is closed: the late quiz resolves nothing (D-27 §2)');
      assert.ok(r.body.units.length > 0, 'its answers are evidence');

      // Attribution: the submission is Day 1's primary quiz, not Day 2's.
      const attributed = await t.database.handle.db
        .selectFrom('quiz_submission')
        .innerJoin('quiz', 'quiz.id', 'quiz_submission.quiz_id')
        .select(['quiz.kind', 'quiz.planned_on', 'quiz_submission.submitted_on'])
        .where('quiz.id', '=', late.quizId)
        .executeTakeFirstOrThrow();
      assert.deepEqual(attributed, { kind: 'primary', planned_on: '2026-10-02', submitted_on: '2026-10-03' });

      // A retry of the late submission changes nothing.
      const facts = await factCounts(t);
      const retried = await submit(t, token, late, 'correct');
      assert.equal(retried.status, 200);
      assert.deepEqual(retried.body, r.body);
      assert.deepEqual(await factCounts(t), facts);

      // Day 2 still has its own required review, and its own primary quiz can be built (once).
      let d = await dashboard(t, token);
      assert.deepEqual(d.requiredToday, { dueLearningUnitIds: [HASH], resolved: false, primarySubmitted: false });
      assert.equal(d.nextAction.kind, 'take_primary_quiz');
      assert.equal(d.debt.outstanding, 1, 'only Day 1, which closed without a qualifying attempt');
      const today = await buildQuiz(t, token, 'primary');
      assert.equal(today.status, 200, JSON.stringify(today.body));
      assert.equal(today.body.plannedOn, '2026-10-03');
      assert.notEqual(today.body.quizId, late.quizId);
      assert.equal((await buildQuiz(t, token, 'primary')).body.quizId, today.body.quizId, 'asking again returns the open quiz');

      const done = await submit(t, token, today.body, 'correct');
      assert.equal(done.status, 200, JSON.stringify(done.body));
      assert.equal(done.body.cleared, 'required_assessment');
      assert.equal(done.body.debtOutstanding, 1);
      assert.equal((await buildQuiz(t, token, 'primary')).body.error, 'already_resolved');

      // Day 2 closes resolved: no further debt.
      t.clock.set(middayOf(3));
      d = await dashboard(t, token);
      assert.deepEqual(d.debt.items.map((i: { requiredOn: string }) => i.requiredOn), ['2026-10-02']);
      const day2Primaries = await t.database.handle.db.selectFrom('quiz').select('id').where('kind', '=', 'primary').where('planned_on', '=', '2026-10-03').execute();
      assert.equal(day2Primaries.length, 1, 'no duplicate primary quiz for Day 2');
      assert.deepEqual((await verifyJourney(t.database.handle.db, await journeyIdOf(t, token))).mismatches, []);
    } finally {
      await t.close();
    }
  });

  it('a late backlog quiz is evidence and clears its original debt item while that item is outstanding (DEBT-03, A-15)', async () => {
    const t = await setup();
    try {
      const token = await enrol(t, 'kiran');
      await logUnits(t, token, [HASH]);
      t.clock.set(lateEveningOf(3)); // 23:50 on Day 3 (2026-10-04); Days 1 and 2 are backlog
      let d = await dashboard(t, token);
      assert.deepEqual(d.debt.items.map((i: { requiredOn: string }) => i.requiredOn), ['2026-10-02', '2026-10-03']);
      const backlog: QuizView = (await buildQuiz(t, token, 'debt_clearing')).body;
      assert.equal(backlog.plannedOn, '2026-10-04');

      t.clock.set(justAfterMidnightOf(3)); // 00:10 on Day 4: Day 3 closes as a third item and the lock engages
      const r = await submit(t, token, backlog, 'correct');
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.submittedOn, '2026-10-05');
      assert.equal(r.body.qualifying, true);
      assert.equal(r.body.cleared, 'debt_item', 'its original target (Day 1) is still outstanding');
      assert.equal(r.body.lockReleased, true, 'a qualifying debt-clearing quiz unlocks (DEBT-05)');
      assert.equal(r.body.debtOutstanding, 2);
      assert.ok(r.body.units.length > 0 && r.body.units[0].retentionAfter !== null, 'evidence applied');
      d = await dashboard(t, token);
      assert.deepEqual(d.debt.items.map((i: { requiredOn: string }) => i.requiredOn), ['2026-10-03', '2026-10-04'], 'only its own target was cleared');

      // Idempotent: the same submission returns the stored result and writes nothing.
      const facts = await factCounts(t);
      const retried = await submit(t, token, backlog, 'correct');
      assert.equal(retried.status, 200);
      assert.deepEqual(retried.body, r.body);
      assert.deepEqual(await factCounts(t), facts);
      assert.deepEqual((await verifyJourney(t.database.handle.db, await journeyIdOf(t, token))).mismatches, []);
    } finally {
      await t.close();
    }
  });

  it('a late backlog quiz whose debt item was already cleared is evidence only and leaves other debt untouched', async () => {
    const t = await setup();
    try {
      const token = await enrol(t, 'lata');
      await logUnits(t, token, [HASH]);
      t.clock.set(lateEveningOf(3)); // Day 3; backlog: Days 1 and 2
      const stale: QuizView = (await buildQuiz(t, token, 'debt_clearing')).body;

      // After midnight a new backlog quiz for the same (oldest) item is built and clears it first.
      t.clock.set(justAfterMidnightOf(3));
      const fresh = await takeQuiz(t, token, 'debt_clearing', 'correct');
      assert.notEqual(fresh.quiz.quizId, stale.quizId);
      assert.equal(fresh.result.cleared, 'debt_item');
      let d = await dashboard(t, token);
      const itemsBefore = d.debt.items.map((i: { requiredOn: string }) => i.requiredOn);
      assert.deepEqual(itemsBefore, ['2026-10-03', '2026-10-04']);
      const debtBefore = (await t.database.handle.db.selectFrom('debt_state').select('state').executeTakeFirstOrThrow()).state;

      const r = await submit(t, token, stale, 'correct');
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.qualifying, true);
      assert.equal(r.body.cleared, null);
      assert.equal(r.body.debtNoEffect, 'target_not_outstanding', 'never redirected to another item');
      assert.equal(r.body.lockReleased, false);
      assert.equal(r.body.debtOutstanding, 2);
      assert.ok(r.body.units.length > 0 && r.body.units[0].retentionAfter !== null, 'evidence applied');
      d = await dashboard(t, token);
      assert.deepEqual(d.debt.items.map((i: { requiredOn: string }) => i.requiredOn), itemsBefore);
      assert.deepEqual((await t.database.handle.db.selectFrom('debt_state').select('state').executeTakeFirstOrThrow()).state, debtBefore);

      const facts = await factCounts(t);
      const retried = await submit(t, token, stale, 'correct');
      assert.equal(retried.status, 200);
      assert.deepEqual(retried.body, r.body);
      assert.deepEqual(await factCounts(t), facts);
      assert.deepEqual((await verifyJourney(t.database.handle.db, await journeyIdOf(t, token))).mismatches, []);
    } finally {
      await t.close();
    }
  });

  it('a backlog quiz whose stored target is missing or invalid is evidence only: no crash, no debt change, no redirection (Q-34)', async () => {
    const t = await setup();
    try {
      const token = await enrol(t, 'nila');
      await logUnits(t, token, [HASH]);
      t.clock.set(lateEveningOf(3)); // Day 3; backlog: Days 1 and 2
      const valid: QuizView = (await buildQuiz(t, token, 'debt_clearing')).body;

      // Persisted quizzes whose target is missing or invalid: copies of the real quiz with a corrupted `issued_for`
      // (the quiz table is append-only, so rows are inserted, never edited).
      const db = t.database.handle.db;
      const row = await db.selectFrom('quiz').selectAll().where('id', '=', valid.quizId).executeTakeFirstOrThrow();
      const invalidTargets: readonly [string, unknown, 'correct' | 'wrong'][] = [
        ['missing (JSON null)', null, 'correct'],
        ['empty object', {}, 'correct'],
        ['debt item without a date', { kind: 'debt_item' }, 'correct'],
        ['impossible date', { kind: 'debt_item', requiredOn: '2026-13-45' }, 'correct'],
        ['a target of another quiz kind', { kind: 'required_assessment' }, 'correct'],
        ['missing, below 35%', null, 'wrong'],
      ];
      const corrupted: { label: string; quiz: QuizView; mode: 'correct' | 'wrong' }[] = [];
      for (const [label, issuedFor, mode] of invalidTargets) {
        const { id: _id, created_at: _created, ...copy } = row;
        const inserted = await db.insertInto('quiz').values({ ...copy, issued_for: JSON.stringify(issuedFor), questions: JSON.stringify(row.questions) }).returning('id').executeTakeFirstOrThrow();
        corrupted.push({ label, quiz: { ...valid, quizId: inserted.id }, mode });
      }

      t.clock.set(justAfterMidnightOf(3)); // Day 4: Day 3 closes as a third item and the lock engages
      const d = await dashboard(t, token);
      assert.deepEqual(d.debt.items.map((i: { requiredOn: string }) => i.requiredOn), ['2026-10-02', '2026-10-03', '2026-10-04']);
      assert.equal(d.debt.locked, true);
      const debtBefore = (await db.selectFrom('debt_state').select('state').executeTakeFirstOrThrow()).state;

      for (const { label, quiz, mode } of corrupted) {
        const r = await submit(t, token, quiz, mode);
        assert.equal(r.status, 200, `${label}: ${JSON.stringify(r.body)}`);
        assert.equal(r.body.qualifying, mode === 'correct', label);
        assert.equal(r.body.cleared, null, label);
        assert.equal(r.body.debtNoEffect, mode === 'correct' ? 'no_target' : 'not_qualifying', label);
        assert.equal(r.body.lockReleased, false, label);
        assert.equal(r.body.locked, true, label);
        assert.equal(r.body.debtOutstanding, 3, label);
        assert.ok(r.body.units.length > 0 && r.body.units[0].retentionAfter !== null, `${label}: evidence applied`);
        assert.deepEqual((await db.selectFrom('debt_state').select('state').executeTakeFirstOrThrow()).state, debtBefore, `${label}: debt untouched`);

        const facts = await factCounts(t);
        const retried = await submit(t, token, quiz, mode);
        assert.equal(retried.status, 200, label);
        assert.deepEqual(retried.body, r.body, `${label}: a retry returns the stored result`);
        assert.deepEqual(await factCounts(t), facts, `${label}: a retry writes nothing`);
      }
      const stored = await db.selectFrom('quiz_submission').select('quiz_id').where('quiz_id', 'in', corrupted.map((c) => c.quiz.quizId)).execute();
      assert.equal(stored.length, corrupted.length, 'every submission is recorded');

      // The valid quiz still clears exactly its own item.
      const ok = await submit(t, token, valid, 'correct');
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
      assert.equal(ok.body.cleared, 'debt_item');
      assert.deepEqual((await dashboard(t, token)).debt.items.map((i: { requiredOn: string }) => i.requiredOn), ['2026-10-03', '2026-10-04']);
      assert.deepEqual((await verifyJourney(db, await journeyIdOf(t, token))).mismatches, [], 'replay applies the same rule');
    } finally {
      await t.close();
    }
  });

  it('a genuine failure while processing a late backlog quiz leaves no trace, and the same submission then succeeds (D-09 §3.2)', async () => {
    const database = await createTestDatabase();
    await ingestFixture(database.handle.db, FIXTURE);
    let fail = true;
    const t = await setup({
      database,
      deps: { faultInjection: { afterCoreBeforeCommit: () => { if (fail) throw new Error('injected failure after evidence processing'); } } },
    });
    try {
      const token = await enrol(t, 'mani');
      await logUnits(t, token, [HASH]);
      t.clock.set(lateEveningOf(3));
      const backlog: QuizView = (await buildQuiz(t, token, 'debt_clearing')).body;
      t.clock.set(justAfterMidnightOf(3));
      await dashboard(t, token); // closes Day 3 in its own transaction
      const facts = await factCounts(t);

      const failed = await submit(t, token, backlog, 'correct');
      assert.equal(failed.status, 500);
      assert.deepEqual(await factCounts(t), facts, 'no submission, response, snapshot, LU or debt change');

      fail = false;
      const ok = await submit(t, token, backlog, 'correct');
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
      assert.equal(ok.body.cleared, 'debt_item');
      assert.deepEqual((await verifyJourney(database.handle.db, await journeyIdOf(t, token))).mismatches, []);
    } finally {
      await t.close();
      await database.drop();
    }
  });
});

describe('exited learning units never return to the revision queue (EXIT-02, Q-31)', () => {
  it('an exited LU is never required, never quizzed, and re-logging does not restart its cycle', async () => {
    const t = await setup();
    try {
      const token = await enrol(t, 'jaya');
      await logUnits(t, token, [HASH, DP]);
      // The development content has no L3/L4 questions, so no LU can exit on it (D-27 §1). Put one LU into the
      // state the core produces on exit (status exited, no due date, no scheduled interval) to test the app.
      const db = t.database.handle.db;
      const journeyId = await journeyIdOf(t, token);
      const row = await db.selectFrom('lu_state').selectAll().where('journey_id', '=', journeyId).where('learning_unit_id', '=', HASH).executeTakeFirstOrThrow();
      const state = row.state as { schedule: Record<string, unknown> };
      const exited = { ...state, schedule: { ...state.schedule, status: 'exited', nextDueOn: null, scheduledIntervalDays: null, exitedOn: '2026-10-01' } };
      await db.updateTable('lu_state').set({ state: JSON.stringify(exited) }).where('journey_id', '=', journeyId).where('learning_unit_id', '=', HASH).execute();

      for (const day of [1, 3, 8, 22]) {
        t.clock.set(middayOf(day));
        const d = await dashboard(t, token);
        if (d.requiredToday !== null) assert.ok(!d.requiredToday.dueLearningUnitIds.includes(HASH), `day ${day}: not required`);
        const unit = d.units.find((u: { learningUnitId: string }) => u.learningUnitId === HASH);
        assert.equal(unit.status, 'exited');
        assert.equal(unit.nextDueOn, null);
        const built = await buildQuiz(t, token, 'primary');
        if (built.status === 200) {
          for (const q of (built.body as QuizView).questions) assert.ok(!QUESTION_UNITS.get(q.questionId)!.every((u) => u === HASH), `day ${day}: no quiz question for the exited LU`);
          await submit(t, token, built.body, 'correct');
        }
        const debtQuiz = await buildQuiz(t, token, 'debt_clearing');
        if (debtQuiz.status === 200) {
          for (const q of (debtQuiz.body as QuizView).questions) assert.ok(!QUESTION_UNITS.get(q.questionId)!.every((u) => u === HASH));
        }
      }

      const relog = await logUnits(t, token, [HASH]);
      assert.equal(relog.status, 200);
      assert.deepEqual(relog.body.units, [{ learningUnitId: HASH, title: 'Hashing: chaining and open addressing', outcome: 'recorded_only_exited', nextDueOn: null }]);
      const after = (await dashboard(t, token)).units.find((u: { learningUnitId: string }) => u.learningUnitId === HASH);
      assert.equal(after.status, 'exited');
      assert.equal(after.nextDueOn, null);
      assert.equal(after.cycle, 1, 'no new cycle without a confirmed re-entry (EXIT-04)');
    } finally {
      await t.close();
    }
  });
});

describe('Day 0 (Q-33)', () => {
  it('logging on Day 0 and skipping any quiz creates no debt when Day 0 closes', async () => {
    const t = await setup();
    try {
      const token = await enrol(t, 'kiran');
      await logUnits(t, token, [HASH, DP, MST]);
      t.clock.set(middayOf(1));
      const d = await dashboard(t, token);
      assert.equal(d.debt.outstanding, 0);
      assert.equal(d.debt.locked, false);
      assert.deepEqual(d.requiredToday.dueLearningUnitIds, [DP, HASH, MST]);
      const ledger = await t.database.handle.db.selectFrom('day_ledger').selectAll().orderBy('local_date').execute();
      assert.deepEqual(
        ledger.map((r) => [r.local_date, r.required_lu_ids, r.closed_at !== null]),
        [
          ['2026-10-01', null, true],
          ['2026-10-02', [DP, HASH, MST], false],
        ],
      );
      const unauth = await call(t.app, 'GET', '/api/journey/dashboard', null);
      assert.equal(unauth.status, 401);
    } finally {
      await t.close();
    }
  });
});
