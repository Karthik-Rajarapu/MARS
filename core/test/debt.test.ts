/** Revision debt tests: DEBT-01…09 (with C-09, C-10, A-05, A-15, Q-13), invalid inputs, properties, cross-module. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { scoreAttempt, type AttemptScore, type AttemptStatus } from '../src/assessment/assessment.ts';
import {
  applyAttemptToDebt,
  canLogLearning,
  closeDebtDay,
  createDebtState,
  requiredAssessmentFor,
  validateDebtState,
  type AttemptTarget,
  type DebtState,
  type DebtUpdate,
} from '../src/debt/debt.ts';
import { InvalidInputError } from '../src/errors.ts';
import { applyLuEvidence, type LuEvidenceResponse, type LuState } from '../src/evidence/evidence.ts';
import { createMasteryState } from '../src/mastery/mastery.ts';
import { PARAMETER_SET_V1 as P } from '../src/parameters.ts';
import { createRetentionState, type AttemptKind } from '../src/retention/retention.ts';
import { createRevisionSchedule } from '../src/scheduling/interval.ts';
import { ANCHOR, PROPERTY_SEED, day, withStatus } from './support.ts';

/** A finished attempt scoring `correct` of `total` one-point questions (all answered). */
function score(correct: number, total = 10, status: AttemptStatus = 'submitted'): AttemptScore {
  return scoreAttempt(
    { status, questions: Array.from({ length: total }, (_, i) => ({ questionId: `q${i}`, pointsPossible: 1, answer: { pointsEarned: i < correct ? 1 : 0 } })) },
    P,
  );
}
const PASS = (): AttemptScore => score(7); // 70%
const FAIL = (): AttemptScore => score(3); // 30%

const TODAY: AttemptTarget = { kind: 'required_assessment' };
const item = (onDay: number): AttemptTarget => ({ kind: 'debt_item', requiredOn: day(onDay) });

function attempt(state: DebtState, kind: AttemptKind, onDay: number, issuedFor: AttemptTarget | null, s: AttemptScore = PASS()): DebtUpdate {
  return applyAttemptToDebt(state, { kind, on: day(onDay), issuedFor, score: s }, P);
}

function close(state: DebtState, onDay: number, required = true): DebtUpdate {
  return closeDebtDay(state, day(onDay), required ? { dueLuIds: [`lu-${onDay}`] } : null, P);
}

/** Closes days `from`..`to` with a required assessment and no qualifying attempt. */
function missDays(state: DebtState, from: number, to: number): DebtState {
  let s = state;
  for (let d = from; d <= to; d++) s = close(s, d).state;
  return s;
}

const kinds = (u: DebtUpdate): string[] => u.transitions.map((t) => t.kind);

describe('DEBT-01/02 debt items from unfinished required assessments', () => {
  it('a day closing with an unresolved required assessment creates one item with its due LUs', () => {
    const u = closeDebtDay(createDebtState(), day(1), { dueLuIds: ['a', 'b'] }, P);
    assert.deepEqual(u.state.items, [{ requiredOn: day(1), dueLuIds: ['a', 'b'] }]);
    assert.deepEqual(kinds(u), ['debt_item_created']);
  });

  it('no required assessment → no item; a resolved one → no item', () => {
    assert.deepEqual(close(createDebtState(), 1, false).state.items, []);
    const resolved = attempt(createDebtState(), 'primary_recommended', 1, TODAY).state;
    assert.deepEqual(close(resolved, 1).state.items, []);
  });

  it('CMP-05: an abandoned primary leaves the required assessment unresolved → debt', () => {
    const u = attempt(createDebtState(), 'primary_recommended', 1, TODAY, score(10, 10, 'abandoned'));
    assert.equal(u.noEffect, 'not_qualifying');
    assert.equal(close(u.state, 1).state.items.length, 1);
  });

  it('CMP-03: a submitted primary below 35% resolves nothing → debt', () => {
    const u = attempt(createDebtState(), 'primary_recommended', 1, TODAY, FAIL());
    assert.equal(u.noEffect, 'not_qualifying');
    assert.equal(close(u.state, 1).state.items.length, 1);
  });
});

describe('DEBT-03 a qualifying attempt clears exactly the item it was issued for (A-15)', () => {
  it('primary, topic-focus primary (FOC-03) and retry resolve today’s required assessment', () => {
    for (const kind of ['primary_recommended', 'primary_topic_focus', 'retry'] as const) {
      const u = attempt(createDebtState(), kind, 1, TODAY);
      assert.equal(u.noEffect, null, kind);
      assert.deepEqual(kinds(u), ['required_assessment_resolved']);
      assert.equal(close(u.state, 1).state.items.length, 0);
    }
  });

  it('a failed primary then a qualifying immediate retry clears the day (REC-02)', () => {
    const failed = attempt(createDebtState(), 'primary_recommended', 1, TODAY, FAIL()).state;
    const retried = attempt(failed, 'retry', 1, TODAY).state;
    assert.equal(close(retried, 1).state.items.length, 0);
  });

  it('a debt-clearing quiz clears its targeted item — not the oldest unless that is the target', () => {
    const s = missDays(createDebtState(), 1, 2);
    const u = attempt(s, 'debt_clearing', 3, item(2));
    assert.deepEqual(u.state.items.map((i) => i.requiredOn), [day(1)]);
    assert.deepEqual(kinds(u), ['debt_item_cleared']);
  });

  it('a retry of a debt-clearing quiz may clear the same item (USER_FLOWS F8)', () => {
    const s = missDays(createDebtState(), 1, 1);
    const failed = attempt(s, 'debt_clearing', 2, item(1), FAIL());
    assert.equal(failed.state.items.length, 1);
    assert.equal(attempt(failed.state, 'retry', 2, item(1)).state.items.length, 0);
  });

  it('a target that is no longer outstanding clears nothing; nothing else is inferred', () => {
    const s = missDays(createDebtState(), 1, 2);
    const cleared = attempt(s, 'debt_clearing', 3, item(1)).state;
    const again = attempt(cleared, 'debt_clearing', 3, item(1));
    assert.equal(again.noEffect, 'target_not_outstanding');
    assert.deepEqual(again.state, cleared);
  });

  it('a second qualifying attempt for the already-resolved required assessment changes nothing', () => {
    const s = attempt(createDebtState(), 'primary_recommended', 1, TODAY).state;
    assert.equal(attempt(s, 'retry', 1, TODAY).noEffect, 'already_resolved');
  });

  it('a primary not issued for any required assessment resolves nothing', () => {
    assert.equal(attempt(createDebtState(), 'primary_recommended', 1, null).noEffect, 'no_target');
  });
});

describe('DEBT-04/05 lock and unlock (C-10, Q-13)', () => {
  it('the lock engages on the increment that makes the count 3, not before', () => {
    const two = missDays(createDebtState(), 1, 2);
    assert.equal(two.locked, false);
    const three = close(two, 3);
    assert.equal(three.state.locked, true);
    assert.deepEqual(kinds(three), ['debt_item_created', 'lock_engaged']);
  });

  it('a qualifying primary for today unlocks without reducing the count', () => {
    const locked = missDays(createDebtState(), 1, 3);
    const u = attempt(locked, 'primary_recommended', 4, TODAY);
    assert.equal(u.state.locked, false);
    assert.equal(u.state.items.length, 3);
    assert.deepEqual(kinds(u), ['required_assessment_resolved', 'lock_released']);
  });

  it('a qualifying debt-clearing quiz unlocks and reduces the count by one', () => {
    const locked = missDays(createDebtState(), 1, 3);
    const u = attempt(locked, 'debt_clearing', 4, item(1));
    assert.equal(u.state.locked, false);
    assert.equal(u.state.items.length, 2);
    assert.deepEqual(kinds(u), ['debt_item_cleared', 'lock_released']);
  });

  it('the lock re-engages on the next increment while the count is ≥ 3', () => {
    const unlocked = attempt(missDays(createDebtState(), 1, 3), 'primary_recommended', 4, TODAY).state;
    const day4 = close(unlocked, 4); // resolved: no increment
    assert.equal(day4.state.locked, false);
    const day5 = close(day4.state, 5); // missed: 4 items
    assert.equal(day5.state.locked, true);
    assert.deepEqual(kinds(day5), ['debt_item_created', 'lock_engaged']);
  });

  it('after clearing to 2, the next increment back to 3 engages the lock again', () => {
    const two = attempt(missDays(createDebtState(), 1, 3), 'debt_clearing', 4, item(1)).state;
    const back = close(two, 4);
    assert.equal(back.state.items.length, 3);
    assert.equal(back.state.locked, true);
  });

  it('a below-35% attempt never unlocks (CMP-03); neither does an abandoned one (CMP-05)', () => {
    const locked = missDays(createDebtState(), 1, 3);
    assert.equal(attempt(locked, 'debt_clearing', 4, item(1), FAIL()).state.locked, true);
    assert.equal(attempt(locked, 'primary_recommended', 4, TODAY, score(10, 10, 'abandoned')).state.locked, true);
  });

  it('extension, baseline, post-log and manual-revision attempts never unlock, whatever their score', () => {
    const locked = missDays(createDebtState(), 1, 3);
    for (const kind of ['extension', 'baseline', 'post_log', 'manual_revision'] as const) {
      const u = attempt(locked, kind, 4, null, score(10));
      assert.equal(u.noEffect, 'not_unlock_capable', kind);
      assert.equal(u.state.locked, true);
      assert.throws(() => attempt(locked, kind, 4, TODAY), InvalidInputError, `${kind} cannot be issued for a required assessment`);
    }
  });

  it('EXT-05: a qualifying extension never substitutes for an uncompleted primary', () => {
    const ext = attempt(createDebtState(), 'extension', 1, null, score(10)).state;
    assert.equal(close(ext, 1).state.items.length, 1);
  });
});

describe('DEBT-06/08/09 debt-clearing, lock scope and GDL', () => {
  it('DEBT-06: a debt-clearing quiz must target a specific debt item', () => {
    const s = missDays(createDebtState(), 1, 1);
    assert.throws(() => attempt(s, 'debt_clearing', 2, null), InvalidInputError);
    assert.throws(() => attempt(s, 'debt_clearing', 2, TODAY), InvalidInputError);
  });

  it('DEBT-08 / LOG-05: the lock blocks only Exam Prep logging; GDL logging stays available', () => {
    const locked = missDays(createDebtState(), 1, 3);
    assert.equal(canLogLearning(locked, 'exam_prep', P), false);
    assert.equal(canLogLearning(locked, 'gdl', P), true);
    assert.equal(canLogLearning(createDebtState(), 'exam_prep', P), true);
  });

  it('DEBT-09: GDL attempts never change debt or the lock, and GDL LUs never make a day required', () => {
    const locked = missDays(createDebtState(), 1, 3);
    const u = attempt(locked, 'gdl', 4, null, score(10));
    assert.equal(u.noEffect, 'gdl');
    assert.deepEqual(u.state, locked);
    const gdlLu = { luId: 'g', domain: 'gdl' as const, schedule: createRevisionSchedule(ANCHOR, P).schedule };
    assert.equal(requiredAssessmentFor([gdlLu], day(5)), null);
  });
});

describe('DEBT-01 required assessment from the schedules', () => {
  const lu = (luId: string, dueDay: number | null, status: 'active' | 'exited' | 'inactive' = 'active') => {
    const base = createRevisionSchedule(ANCHOR, P).schedule;
    const schedule = status === 'active' ? { ...base, nextDueOn: dueDay === null ? base.nextDueOn : day(dueDay) } : withStatus(base, status);
    return { luId, domain: 'exam_prep' as const, schedule };
  };

  it('due and overdue active Exam Prep LUs make the day required; future, exited and inactive do not', () => {
    const r = requiredAssessmentFor([lu('due', 5), lu('overdue', 2), lu('future', 9), lu('exited', null, 'exited'), lu('inactive', null, 'inactive')], day(5));
    assert.deepEqual(r, { dueLuIds: ['due', 'overdue'] });
    assert.equal(requiredAssessmentFor([lu('future', 9)], day(5)), null);
  });

  it('a newly logged LU is due on Day 1, so Day 0 alone is not required (CAD-03; audit Q-33)', () => {
    const fresh = { luId: 'new', domain: 'exam_prep' as const, schedule: createRevisionSchedule(day(0), P).schedule };
    assert.equal(requiredAssessmentFor([fresh], day(0)), null);
    assert.deepEqual(requiredAssessmentFor([fresh], day(1)), { dueLuIds: ['new'] });
  });
});

describe('DEBT invalid inputs and ordering', () => {
  it('days close one at a time and attempts concern open days only', () => {
    const s = close(createDebtState(), 1).state;
    assert.throws(() => close(s, 1), InvalidInputError, 'closing twice');
    assert.throws(() => close(s, 3), InvalidInputError, 'skipping a day');
    assert.throws(() => attempt(s, 'primary_recommended', 1, TODAY), InvalidInputError, 'attempt on a closed day');
    const open = attempt(s, 'primary_recommended', 2, TODAY).state;
    assert.throws(() => attempt(open, 'primary_recommended', 3, TODAY), InvalidInputError, 'day 2 not closed yet');
    assert.throws(() => close(open, 2, false), InvalidInputError, 'resolved a required assessment that did not exist');
  });

  it('rejects malformed states and required assessments', () => {
    assert.throws(() => validateDebtState({ ...createDebtState(), locked: true }, P), InvalidInputError);
    assert.throws(() => validateDebtState({ ...createDebtState(), items: [{ requiredOn: day(1), dueLuIds: ['a'] }] }, P), InvalidInputError);
    assert.throws(() => closeDebtDay(createDebtState(), day(1), { dueLuIds: [] }, P), InvalidInputError);
    assert.throws(() => closeDebtDay(createDebtState(), day(1), { dueLuIds: ['a', 'a'] }, P), InvalidInputError);
    assert.throws(() => attempt(createDebtState(), 'primary_recommended', 1, TODAY, { ...FAIL(), qualifying: true, completed: true }), InvalidInputError);
  });
});

describe('DEBT properties (lock/unlock transitions)', () => {
  const kindArb = fc.constantFrom<AttemptKind>('primary_recommended', 'primary_topic_focus', 'retry', 'debt_clearing', 'extension', 'post_log', 'manual_revision', 'baseline', 'gdl');
  const dayArb = fc.record({
    required: fc.boolean(),
    attempts: fc.array(fc.record({ kind: kindArb, correct: fc.integer({ min: 0, max: 10 }), abandoned: fc.boolean(), pickItem: fc.nat() }), { maxLength: 3 }),
  });

  it('count +1 only at a close; −1 only by a qualifying resolving attempt; locked ⇒ count ≥ 3; lock changes only per DEBT-04/05', () => {
    let engaged = 0;
    let released = 0;
    fc.assert(
      fc.property(fc.array(dayArb, { minLength: 1, maxLength: 30 }), (days) => {
        let s = createDebtState();
        days.forEach((d, index) => {
          const onDay = index + 1;
          for (const a of d.attempts) {
            let target: AttemptTarget | null = null;
            if (a.kind === 'debt_clearing') {
              if (s.items.length === 0) continue;
              target = { kind: 'debt_item', requiredOn: s.items[a.pickItem % s.items.length]?.requiredOn ?? day(0) };
            } else if (['primary_recommended', 'primary_topic_focus', 'retry'].includes(a.kind) && d.required) {
              target = TODAY;
            }
            const before = s;
            const u = attempt(s, a.kind, onDay, target, score(a.correct, 10, a.abandoned ? 'abandoned' : 'submitted'));
            const delta = u.state.items.length - before.items.length;
            assert.ok(delta === 0 || delta === -1);
            if (u.noEffect !== null) assert.deepEqual(u.state, before);
            if (delta === -1 || (before.locked && !u.state.locked)) {
              assert.ok(u.noEffect === null && ['primary_recommended', 'primary_topic_focus', 'retry', 'debt_clearing'].includes(a.kind));
              assert.ok(!a.abandoned && a.correct >= 4, 'only a qualifying attempt resolves or unlocks');
            }
            if (before.locked && !u.state.locked) released++;
            assert.ok(!(u.state.locked && !before.locked), 'attempts never engage the lock');
            s = u.state;
          }
          const before = s;
          const c = closeDebtDay(s, day(onDay), d.required ? { dueLuIds: [`lu${onDay}`] } : null, P);
          const delta = c.state.items.length - before.items.length;
          assert.ok(delta === 0 || delta === 1);
          if (c.state.locked !== before.locked) {
            assert.equal(c.state.locked, true);
            assert.equal(delta, 1);
            assert.ok(c.state.items.length >= P.debt.lockThreshold);
            engaged++;
          }
          if (delta === 1 && c.state.items.length >= P.debt.lockThreshold) assert.equal(c.state.locked, true, 're-engages on the increment');
          s = c.state;
          validateDebtState(s, P);
          if (s.locked) assert.ok(s.items.length >= P.debt.lockThreshold);
        });
      }),
      { seed: PROPERTY_SEED, numRuns: 400 },
    );
    assert.ok(engaged > 0 && released > 0, 'non-vacuity: the seeded runs engage and release the lock');
  });
});

describe('cross-module: attempt → scoring → qualification → debt (CMP + DEBT + D-23)', () => {
  /** Two Exam Prep LUs logged on Day 0 and one GDL LU; a week of quizzes driven by the real schedules. */
  it('a missed week locks logging; a qualifying primary unlocks; debt-clearing reduces the count', () => {
    const lu = (): LuState => ({ retention: createRetentionState(ANCHOR, P), mastery: createMasteryState(), schedule: createRevisionSchedule(ANCHOR, P).schedule });
    const states = new Map<string, LuState>([['a', lu()], ['b', lu()], ['g', lu()]]);
    const domainOf = (id: string): 'exam_prep' | 'gdl' => (id === 'g' ? 'gdl' : 'exam_prep');
    const required = (onDay: number) => requiredAssessmentFor([...states].map(([luId, s]) => ({ luId, domain: domainOf(luId), schedule: s.schedule })), day(onDay));
    let debt = createDebtState();

    // Day 0: logging allowed, nothing required yet (first reviews are on Day 1).
    assert.equal(canLogLearning(debt, 'exam_prep', P), true);
    assert.equal(required(0), null);
    debt = closeDebtDay(debt, day(0), required(0), P).state;

    // Days 1–3: due reviews, no quiz taken → three items, locked on Day 3.
    for (const d of [1, 2, 3]) {
      const r = required(d);
      assert.deepEqual(r, { dueLuIds: ['a', 'b'] }, 'the GDL LU is never part of a required assessment');
      debt = closeDebtDay(debt, day(d), r, P).state;
    }
    assert.equal(debt.items.length, 3);
    assert.equal(debt.locked, true);
    assert.equal(canLogLearning(debt, 'exam_prep', P), false);
    assert.equal(canLogLearning(debt, 'gdl', P), true);

    // Day 4: the required assessment is fixed at the start of the day, before its evidence moves due dates.
    const required4 = required(4);
    assert.deepEqual(required4, { dueLuIds: ['a', 'b'] });
    // A primary quiz on the carried-forward LUs; 8 of 10 correct → qualifying.
    const answers: Record<string, LuEvidenceResponse[]> = {
      a: Array.from({ length: 5 }, (_, i) => ({ correct: i < 4, difficulty: 0, mappedLuCount: 1, level: 1 as const, source: 'trusted' as const, examEquivalent: false, firstTime: true })),
      b: Array.from({ length: 5 }, (_, i) => ({ correct: i < 4, difficulty: 0, mappedLuCount: 1, level: 1 as const, source: 'trusted' as const, examEquivalent: false, firstTime: true })),
    };
    const quiz = scoreAttempt(
      { status: 'submitted', questions: Object.entries(answers).flatMap(([id, rs]) => rs.map((r, i) => ({ questionId: `${id}${i}`, pointsPossible: 1, answer: { pointsEarned: r.correct ? 1 : 0 } }))) },
      P,
    );
    assert.equal(quiz.qualifying, true);
    for (const [id, rs] of Object.entries(answers)) {
      const s = states.get(id);
      assert.ok(s !== undefined);
      states.set(id, applyLuEvidence({ state: s, attemptKind: 'primary_recommended', responses: rs, assessedOn: day(4), confidence: null, examAttemptOn: null }, P).state);
    }
    const unlocked = applyAttemptToDebt(debt, { kind: 'primary_recommended', on: day(4), issuedFor: TODAY, score: quiz }, P);
    assert.deepEqual(unlocked.transitions.map((t) => t.kind), ['required_assessment_resolved', 'lock_released']);
    assert.equal(unlocked.state.items.length, 3, 'today’s primary clears no existing item');
    assert.equal(canLogLearning(unlocked.state, 'exam_prep', P), true);

    // Same day: a debt-clearing quiz for the oldest item, 4/10 → qualifying → count 2.
    const clearing = applyAttemptToDebt(unlocked.state, { kind: 'debt_clearing', on: day(4), issuedFor: { kind: 'debt_item', requiredOn: day(1) }, score: score(4) }, P);
    assert.deepEqual(clearing.state.items.map((i) => i.requiredOn), [day(2), day(3)]);
    // The reviews moved the LUs' due dates past Day 4; the day still closes against its start-of-day requirement.
    assert.equal(required(4), null);
    debt = closeDebtDay(clearing.state, day(4), required4, P).state;
    assert.equal(debt.items.length, 2);
    assert.equal(debt.locked, false);
  });
});
