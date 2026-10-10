/** D-02 unit tests: worked examples (§10, chained with D-01), constraints C1–C8, boundaries, invalid inputs. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { InvalidInputError } from '../src/errors.ts';
import { PARAMETER_SET_V1 as P, type ParameterSet } from '../src/parameters.ts';
import { applyRetentionEvidence, createRetentionState, type RetentionResponse, type RetentionState } from '../src/retention/retention.ts';
import {
  applyAssessmentToSchedule,
  applyRelearnToSchedule,
  applySyllabusRemovalToSchedule,
  createRevisionSchedule,
  normalizeConfidence,
  overdueDays,
  type RevisionSchedule,
  type ScheduleAssessmentInput,
  type ScheduleUpdate,
} from '../src/scheduling/interval.ts';
import { daysBetween } from '../src/time/local-date.ts';
import { ANCHOR, assertClose, day, responses } from './support.ts';

const CAL_OFF: ParameterSet = { ...P, version: 'test-calibration-off', interval: { ...P.interval, calibrationMode: false } };

interface Review {
  readonly onDay: number;
  readonly responses: RetentionResponse[];
  readonly confidence?: number;
  readonly levelFourAttained?: boolean;
}

interface Step {
  readonly retention: RetentionState;
  readonly update: ScheduleUpdate;
}

/**
 * Chains D-01 and D-02 as the worked examples do. I_sched for each review is the interval
 * the previous event scheduled (next_due − date it was set from).
 */
function simulate(reviews: readonly Review[], params: ParameterSet = P): Step[] {
  let retention = createRetentionState(ANCHOR, params);
  let schedule: RevisionSchedule = createRevisionSchedule(ANCHOR, params).schedule;
  let scheduledFrom = ANCHOR;
  const steps: Step[] = [];
  for (const review of reviews) {
    const assessedOn = day(review.onDay);
    assert.ok(schedule.nextDueOn !== null);
    const r = applyRetentionEvidence(
      {
        state: retention,
        status: 'active',
        attemptKind: 'primary_recommended',
        responses: review.responses,
        assessedOn,
        scheduledIntervalDays: daysBetween(scheduledFrom, schedule.nextDueOn),
      },
      params,
    );
    assert.equal(r.outcome, 'applied');
    const update = applyAssessmentToSchedule(
      {
        schedule,
        assessedOn,
        accuracy: r.evidence.accuracy,
        updatedHalfLifeDays: r.state.halfLifeDays,
        confidence: review.confidence ?? null,
        levelFourAttained: review.levelFourAttained ?? false,
        examAttemptOn: null,
      },
      params,
    );
    retention = r.state;
    schedule = update.schedule;
    scheduledFrom = assessedOn;
    steps.push({ retention, update });
  }
  return steps;
}

function computation(u: ScheduleUpdate) {
  assert.ok(u.computation !== null);
  return u.computation;
}

function dueDay(u: ScheduleUpdate): number {
  assert.ok(u.schedule.nextDueOn !== null);
  return daysBetween(ANCHOR, u.schedule.nextDueOn);
}

function codes(u: ScheduleUpdate): string[] {
  return u.reasons.map((r) => r.code);
}

function checkpointCeiling(u: ScheduleUpdate): number | undefined {
  return u.reasons.find((r) => r.code === 'SCH_CALIBRATION_CHECKPOINT')?.values['intervalBeforeCeilingDays'];
}

const nominal = (onDay: number): Review => ({ onDay, responses: responses(9, 1, 0) });
const perfect = (onDay: number): Review => ({ onDay, responses: responses(4, 0) });

describe('D-02 §10 worked examples (calibration mode, V1)', () => {
  it('Example 1: nominal student → Days 3, 7, 17, 21, 48', () => {
    const rows: Array<[number, number, number, number, number, number, number]> = [
      // H', I_raw, I_adapt, I_blend, I(C1–C5), I, next due
      [6.213, 2, 2, 2.0, 2, 2, 3],
      [12.425, 4, 4, 4.0, 4, 4, 7],
      [24.85, 14, 8, 9.8, 10, 10, 17],
      [49.701, 14, 16, 15.4, 15, 4, 21],
      [99.401, 14, 32, 26.6, 27, 27, 48],
    ];
    const steps = simulate([1, 3, 7, 17, 21].map(nominal));
    rows.forEach(([h, raw, adapt, blend, preCeiling, interval, due], i) => {
      const step = steps[i];
      assert.ok(step !== undefined);
      const c = computation(step.update);
      assertClose(step.retention.halfLifeDays, h, 1e-3, `H′ row ${i}`);
      assert.equal(c.rawIntervalDays, raw);
      assertClose(c.adaptiveIntervalDays, adapt, 1e-9, `I_adapt row ${i}`);
      assertClose(c.blendedIntervalDays, blend, 1e-9, `I_blend row ${i}`);
      assert.equal(checkpointCeiling(step.update) ?? c.intervalDays, preCeiling);
      assert.equal(c.intervalDays, interval);
      assert.equal(dueDay(step.update), due);
    });
  });

  it('Example 2: perfect student follows the reference ladder, then the 60-day cap', () => {
    const steps = simulate([1, 3, 7, 21].map(perfect));
    const expected: Array<[number, number, number, number]> = [
      // H', I(C1–C5), I, next due
      [9.319, 3, 2, 3],
      [27.957, 8, 4, 7],
      [83.87, 23, 14, 21],
      [251.609, 60, 60, 81],
    ];
    expected.forEach(([h, preCeiling, interval, due], i) => {
      const step = steps[i];
      assert.ok(step !== undefined);
      assertClose(step.retention.halfLifeDays, h, 1e-3);
      assert.equal(checkpointCeiling(step.update) ?? computation(step.update).intervalDays, preCeiling);
      assert.equal(computation(step.update).intervalDays, interval);
      assert.equal(dueDay(step.update), due);
    });
    const last = steps[3];
    assert.ok(last !== undefined);
    assert.ok(codes(last.update).includes('SCH_INTERVAL_CAPPED'));
  });

  it('Example 3: weak start, recovery → Days 2, 3, 5', () => {
    const steps = simulate([
      { onDay: 1, responses: responses(1, 3, 0.5) },
      { onDay: 2, responses: responses(2, 2, 0.5) },
      { onDay: 3, responses: responses(4, 0) },
    ]);
    const expected: Array<[number, number, number, number, number]> = [
      // stage, I_raw, I_adapt, I_blend, next due
      [0, 1, 0.5, 0.65, 2],
      [1, 2, 0.357, 0.85, 3],
      [2, 4, 1.071, 1.95, 5],
    ];
    expected.forEach(([stage, raw, adapt, blend, due], i) => {
      const step = steps[i];
      assert.ok(step !== undefined);
      const c = computation(step.update);
      assert.equal(step.update.schedule.stage, stage);
      assert.equal(c.rawIntervalDays, raw);
      assertClose(c.adaptiveIntervalDays, adapt, 1e-3);
      assertClose(c.blendedIntervalDays, blend, 1e-2);
      assert.equal(dueDay(step.update), due);
    });
    const first = steps[0];
    assert.ok(first !== undefined);
    assert.deepEqual(codes(first.update), ['SCH_LADDER_RESET', 'SCH_RECOVERY_NEXT_DAY']);
  });

  it('Example 4: missed Day-3 review taken on Day 6', () => {
    const cases: Array<[RetentionResponse[], number, number, number]> = [
      // responses, H', I(C1–C5), next due with calibration off
      [responses(4, 0), 24.85, 7, 13],
      [responses(3, 1, 0.8), 9.319, 3, 9],
      [responses(1, 3, 0.5), 3.106, 1, 7],
    ];
    for (const [rs, h, preCeiling, dueOff] of cases) {
      const on = simulate([nominal(1), { onDay: 6, responses: rs }]);
      const off = simulate([nominal(1), { onDay: 6, responses: rs }], CAL_OFF);
      const stepOn = on[1];
      const stepOff = off[1];
      assert.ok(stepOn !== undefined && stepOff !== undefined);
      assertClose(stepOn.retention.halfLifeDays, h, 1e-3);
      assert.equal(computation(stepOff.update).intervalDays, preCeiling);
      assert.equal(computation(stepOn.update).intervalDays, 1);
      assert.equal(dueDay(stepOn.update), 7);
      assert.equal(dueDay(stepOff.update), dueOff);
      assert.equal(stepOn.update.reasons.find((r) => r.code === 'SCH_DELAY_SHIFTED')?.values['lateDays'], 3);
    }
  });

  it('Example 5: overconfidence shortens the interval from 3 to 2 days', () => {
    const plain = simulate([nominal(1), { onDay: 3, responses: responses(3, 1, 0) }]);
    const confident = simulate([nominal(1), { onDay: 3, responses: responses(3, 1, 0), confidence: 1 }]);
    const a = plain[1];
    const b = confident[1];
    assert.ok(a !== undefined && b !== undefined);
    assertClose(a.retention.halfLifeDays, 5.824, 1e-3);
    assertClose(computation(a.update).adaptiveIntervalDays, 1.875, 1e-3);
    assert.equal(dueDay(a.update), 6);
    assert.equal(computation(b.update).recallTarget, 0.85);
    assertClose(computation(b.update).adaptiveIntervalDays, 1.366, 1e-3);
    assertClose(computation(b.update).blendedIntervalDays, 2.16, 1e-2);
    assert.equal(dueDay(b.update), 5);
    assert.ok(codes(b.update).includes('SCH_CONFIDENCE_MISMATCH'));
  });

  it('Example 6: calibration mode off (future parameter version)', () => {
    assert.deepEqual(simulate([1, 3, 7, 17].map(nominal), CAL_OFF).map((s) => dueDay(s.update)), [3, 7, 17, 32]);
    assert.deepEqual(simulate([1, 4, 12].map(perfect), CAL_OFF).map((s) => dueDay(s.update)), [4, 12, 35]);
    const withL4 = simulate([perfect(1), perfect(4), { ...perfect(12), levelFourAttained: true }], CAL_OFF);
    const last = withL4[2];
    assert.ok(last !== undefined);
    assert.equal(dueDay(last.update), 21);
    assert.ok(codes(last.update).includes('SCH_EXIT_CONFIRMATION'));
  });
});

function input(schedule: RevisionSchedule, onDay: number, accuracy: number, halfLife: number, extra: Partial<ScheduleAssessmentInput> = {}): ScheduleAssessmentInput {
  return {
    schedule,
    assessedOn: day(onDay),
    accuracy,
    updatedHalfLifeDays: halfLife,
    confidence: null,
    levelFourAttained: false,
    examAttemptOn: null,
    ...extra,
  };
}

const fresh = (): RevisionSchedule => createRevisionSchedule(ANCHOR, P).schedule;

describe('D-02 constraints and boundaries', () => {
  it('invariant 1: a new LU is due on Day 1 at stage 0', () => {
    const u = createRevisionSchedule(ANCHOR, P);
    assert.equal(dueDay(u), 1);
    assert.equal(u.schedule.stage, 0);
    assert.deepEqual(codes(u), ['SCH_FIRST_REVIEW_DAY1']);
  });

  it('p exactly 0.35 passes the step; below 0.35 resets to stage 0 with I = 1', () => {
    const pass = applyAssessmentToSchedule(input(fresh(), 1, 0.35, 5), P);
    assert.equal(pass.schedule.stage, 1);
    const fail = applyAssessmentToSchedule(input({ ...fresh(), stage: 2 }, 1, 0.3499, 50), P);
    assert.equal(fail.schedule.stage, 0);
    assert.equal(computation(fail).intervalDays, 1);
  });

  it('C1: exited and inactive LUs have no due date and are not rescheduled', () => {
    for (const status of ['exited', 'inactive'] as const) {
      const s: RevisionSchedule = { ...fresh(), status, nextDueOn: null };
      const u = applyAssessmentToSchedule(input(s, 5, 0.9, 10), P);
      assert.equal(u.schedule, s);
      assert.equal(u.computation, null);
    }
  });

  it('C2: Day-0 evidence keeps the Day-1 due date and the stage', () => {
    const u = applyAssessmentToSchedule(input(fresh(), 0, 1, 9), P);
    assert.equal(dueDay(u), 1);
    assert.equal(u.schedule.stage, 0);
    assert.equal(u.schedule.lastAssessedOn, day(0));
    assert.deepEqual(codes(u), ['SCH_DAY0_KEEPS_DAY1']);
  });

  it('C3: same-day additional evidence keeps the stage and can only pull next_due earlier', () => {
    const first = applyAssessmentToSchedule(input(fresh(), 1, 0.9, 6.213), P);
    assert.equal(dueDay(first), 3);
    const strong = applyAssessmentToSchedule(input(first.schedule, 1, 1, 300), P);
    assert.equal(strong.schedule.stage, 1);
    assert.equal(dueDay(strong), 3);
    assert.ok(codes(strong).includes('SCH_SAME_DAY_ONLY_SHORTEN'));
    const weakButPassing = applyAssessmentToSchedule(input(first.schedule, 1, 0.5, 1), P);
    assert.equal(weakButPassing.schedule.stage, 1);
    assert.equal(dueDay(weakButPassing), 2);
  });

  it('C3 + C4 at stage 0: a failing same-day event keeps stage 0 and gives I = 1', () => {
    const first = applyAssessmentToSchedule(input(fresh(), 1, 0.2, 1.5), P);
    const retry = applyAssessmentToSchedule(input(first.schedule, 1, 0.1, 1), P);
    assert.equal(retry.schedule.stage, 0);
    assert.equal(computation(retry).intervalDays, 1);
    assert.equal(dueDay(retry), 2);
  });

  describe('C3 same-day second assessment after the stage advanced (audit Q-21)', () => {
    // First assessment of Day 7 passes: stage 2 → 3, I = 10, due Day 17.
    const before: RevisionSchedule = { ...fresh(), stage: 2, nextDueOn: day(7), lastAssessedOn: day(3) };
    const first = applyAssessmentToSchedule(input(before, 7, 0.9, 24.85), P);

    it('setup: the first assessment advanced the stage to 3', () => {
      assert.equal(first.schedule.stage, 3);
      assert.equal(dueDay(first), 17);
    });

    it('below 35%: resets the stage to 0, I = 1, due tomorrow', () => {
      const u = applyAssessmentToSchedule(input(first.schedule, 7, 0.3499, 20), P);
      assert.equal(u.schedule.stage, 0);
      assert.equal(computation(u).rawIntervalDays, 1);
      assert.equal(computation(u).intervalDays, 1);
      assert.equal(dueDay(u), 8);
      assert.deepEqual(codes(u), ['SCH_SAME_DAY_ONLY_SHORTEN', 'SCH_LADDER_RESET', 'SCH_RECOVERY_NEXT_DAY']);
    });

    it('exactly 35%: passes, so the stage is unchanged (no reset, no second advance)', () => {
      const u = applyAssessmentToSchedule(input(first.schedule, 7, 0.35, 20), P);
      assert.equal(u.schedule.stage, 3);
      assert.equal(computation(u).rawIntervalDays, 14);
      assert.ok(dueDay(u) <= dueDay(first));
      assert.ok(!codes(u).includes('SCH_LADDER_RESET'));
    });

    it('above 35%: the stage is unchanged and next_due can only move earlier', () => {
      const strong = applyAssessmentToSchedule(input(first.schedule, 7, 1, 365), P);
      assert.equal(strong.schedule.stage, 3);
      assert.equal(dueDay(strong), dueDay(first));
      const weaker = applyAssessmentToSchedule(input(first.schedule, 7, 0.6, 2), P);
      assert.equal(weaker.schedule.stage, 3);
      assert.ok(dueDay(weaker) < dueDay(first));
    });

    it('a stage-0 LU failing again the same day stays at stage 0', () => {
      const failedFirst = applyAssessmentToSchedule(input(fresh(), 1, 0.2, 1.5), P);
      const again = applyAssessmentToSchedule(input(failedFirst.schedule, 1, 0.1, 1), P);
      assert.equal(again.schedule.stage, 0);
      assert.equal(dueDay(again), 2);
    });
  });

  it('C5: the interval is floored at 1 and capped at 60', () => {
    const tiny = applyAssessmentToSchedule(input({ ...fresh(), stage: 0 }, 1, 0.4, 1), CAL_OFF);
    assert.equal(computation(tiny).intervalDays, 1);
    const huge = applyAssessmentToSchedule(input({ ...fresh(), stage: 3, nextDueOn: day(30) }, 30, 1, 365), CAL_OFF);
    assert.equal(computation(huge).intervalDays, 60);
    assert.ok(codes(huge).includes('SCH_INTERVAL_CAPPED'));
  });

  it('C5a: the next uncovered checkpoint caps the interval; none after Day 21', () => {
    const before = applyAssessmentToSchedule(input({ ...fresh(), stage: 2, nextDueOn: day(20) }, 20, 1, 100), P);
    assert.equal(dueDay(before), 21);
    const after = applyAssessmentToSchedule(input({ ...fresh(), stage: 3, nextDueOn: day(21) }, 21, 1, 100), P);
    assert.ok(dueDay(after) > 21);
    assert.equal(checkpointCeiling(after), undefined);
  });

  it('C6: once L4 is attained, the first exit-confirming review is not postponed past Day 21', () => {
    const s: RevisionSchedule = { ...fresh(), stage: 2, nextDueOn: day(12) };
    const u = applyAssessmentToSchedule(input(s, 12, 1, 100, { levelFourAttained: true }), CAL_OFF);
    assert.equal(dueDay(u), 21);
    const noL4 = applyAssessmentToSchedule(input(s, 12, 1, 100), CAL_OFF);
    assert.ok(dueDay(noL4) > 21);
    const afterDay21 = applyAssessmentToSchedule(input({ ...s, nextDueOn: day(22) }, 22, 1, 100, { levelFourAttained: true }), CAL_OFF);
    assert.ok(dueDay(afterDay21) > 22);
  });

  it('C7: re-logged learning pulls next_due to the next day, never later', () => {
    const s: RevisionSchedule = { ...fresh(), stage: 2, nextDueOn: day(10) };
    assert.equal(dueDay(applyRelearnToSchedule(s, day(4), P)), 5);
    assert.equal(dueDay(applyRelearnToSchedule(s, day(12), P)), 10);
    const exited: RevisionSchedule = { ...s, status: 'exited', nextDueOn: null };
    assert.equal(applyRelearnToSchedule(exited, day(4), P).schedule.nextDueOn, null);
  });

  it('C8: syllabus removal makes the LU inactive with no due date', () => {
    const u = applySyllabusRemovalToSchedule(fresh(), P);
    assert.equal(u.schedule.status, 'inactive');
    assert.equal(u.schedule.nextDueOn, null);
  });

  it('overdue days are derived, never stored', () => {
    const s: RevisionSchedule = { ...fresh(), nextDueOn: day(3) };
    assert.equal(overdueDays(s, day(2)), 0);
    assert.equal(overdueDays(s, day(7)), 4);
    assert.equal(overdueDays({ ...s, status: 'exited', nextDueOn: null }, day(7)), null);
  });

  it('confidence scales map linearly onto [0,1]', () => {
    assert.equal(normalizeConfidence(1, 1, 5), 0);
    assert.equal(normalizeConfidence(5, 1, 5), 1);
    assert.equal(normalizeConfidence(3, 1, 5), 0.5);
    assert.throws(() => normalizeConfidence(6, 1, 5), InvalidInputError);
    assert.throws(() => normalizeConfidence(1, 5, 5), InvalidInputError);
  });

  it('underconfidence never lengthens an interval', () => {
    const plain = applyAssessmentToSchedule(input(fresh(), 1, 0.9, 6.213), P);
    const low = applyAssessmentToSchedule(input(fresh(), 1, 0.9, 6.213, { confidence: 0 }), P);
    assert.equal(dueDay(low), dueDay(plain));
  });

  it('records SCH_BEYOND_ATTEMPT_DATE without changing the schedule (D-12 deferred)', () => {
    const s: RevisionSchedule = { ...fresh(), stage: 3, nextDueOn: day(30) };
    const withDate = applyAssessmentToSchedule(input(s, 30, 1, 100, { examAttemptOn: day(35) }), P);
    const without = applyAssessmentToSchedule(input(s, 30, 1, 100), P);
    assert.ok(codes(withDate).includes('SCH_BEYOND_ATTEMPT_DATE'));
    assert.equal(withDate.schedule.nextDueOn, without.schedule.nextDueOn);
  });
});

describe('D-02 invalid inputs', () => {
  const s = fresh();
  const cases: Array<[string, () => unknown]> = [
    ['accuracy > 1', () => applyAssessmentToSchedule(input(s, 1, 1.2, 5), P)],
    ['accuracy NaN', () => applyAssessmentToSchedule(input(s, 1, Number.NaN, 5), P)],
    ['confidence < 0', () => applyAssessmentToSchedule(input(s, 1, 0.5, 5, { confidence: -0.1 }), P)],
    ['H′ below H_MIN', () => applyAssessmentToSchedule(input(s, 1, 0.5, 0.5), P)],
    ['assessed before anchor', () => applyAssessmentToSchedule(input(s, -1, 0.5, 5), P)],
    ['assessed before last assessment', () => applyAssessmentToSchedule(input({ ...s, lastAssessedOn: day(5) }, 4, 0.5, 5), P)],
    ['active schedule without due date', () => applyAssessmentToSchedule(input({ ...s, nextDueOn: null }, 1, 0.5, 5), P)],
    ['exited schedule with a due date', () => applyAssessmentToSchedule(input({ ...s, status: 'exited' }, 1, 0.5, 5), P)],
    ['relearn before anchor', () => applyRelearnToSchedule(s, day(-1), P)],
  ];
  for (const [name, fn] of cases) {
    it(`rejects: ${name}`, () => {
      assert.throws(fn, InvalidInputError);
    });
  }
});
