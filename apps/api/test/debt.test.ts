/**
 * Days, revision debt and the lock through the API on real PostgreSQL: missed days create debt (DEBT-01),
 * three items lock Exam Prep logging (DEBT-04), only a qualifying unlock-capable quiz releases it (DEBT-05),
 * the day boundary follows the student's timezone (A-01, D-27 §2), and exited LUs never return (EXIT-02, Q-31).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { QuizView } from '@mars/contracts';
import { verifyJourney } from '../src/services/replay.ts';
import { call } from './support/harness.ts';
import { buildQuiz, dashboard, enrol, journeyIdOf, logUnits, middayOf, QUESTION_UNITS, setup, submit, takeQuiz } from './support/workflow.ts';

const HASH = 'lu.alg.hashing';
const DP = 'lu.alg.dynamic-programming';
const MST = 'lu.alg.mst';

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
