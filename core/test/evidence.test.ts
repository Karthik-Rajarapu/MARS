/**
 * D-23 tests: the per-LU evidence pipeline (D-01 → D-03 → D-02), the exit transition (audit F1),
 * the persisted scheduled interval (audit Q-28) and re-entry after exit (audit Q-29).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { InvalidInputError } from '../src/errors.ts';
import {
  applyLuEvidence,
  reenterRetentionCycle,
  type LuEvidenceInput,
  type LuEvidenceResponse,
  type LuEvidenceResult,
  type LuState,
} from '../src/evidence/evidence.ts';
import { applyMasteryEvidence, createMasteryState, levelWindowStats, type QuestionLevel } from '../src/mastery/mastery.ts';
import { PARAMETER_SET_V2 as P, type ParameterSet } from '../src/parameters.ts';
import { applyRetentionEvidence, createRetentionState, validateRetentionState } from '../src/retention/retention.ts';
import {
  applyAssessmentToSchedule,
  applyRelearnToSchedule,
  createRevisionSchedule,
  validateRevisionSchedule,
  type RevisionSchedule,
} from '../src/scheduling/interval.ts';
import { daysBetween, type LocalDate } from '../src/time/local-date.ts';
import { ANCHOR, PROPERTY_SEED, assertClose, day, withStatus } from './support.ts';

const CAL_OFF: ParameterSet = { ...P, version: 'test-calibration-off', interval: { ...P.interval, calibrationMode: false } };

/** One answered response. L3/L4 default to official PYQs, L1/L2 to trusted questions; easy (d = 0). */
function q(level: QuestionLevel, correct: boolean, extra: Partial<LuEvidenceResponse> = {}): LuEvidenceResponse {
  return {
    correct,
    difficulty: 0,
    mappedLuCount: 1,
    level,
    source: level >= 3 ? 'official_pyq' : 'trusted',
    examEquivalent: false,
    firstTime: true,
    ...extra,
  };
}

/** `correct` right and `wrong` wrong repeat answers at L1: retention evidence only, no mastery change. */
function recall(correct: number, wrong: number): LuEvidenceResponse[] {
  return [
    ...Array.from({ length: correct }, () => q(1, true, { firstTime: false })),
    ...Array.from({ length: wrong }, () => q(1, false, { firstTime: false })),
  ];
}

function newLu(anchor: LocalDate = ANCHOR, params: ParameterSet = P): LuState {
  return { retention: createRetentionState(anchor, params), mastery: createMasteryState(), schedule: createRevisionSchedule(anchor, params).schedule };
}

function event(state: LuState, onDay: number, responses: LuEvidenceResponse[], extra: Partial<LuEvidenceInput> = {}): LuEvidenceInput {
  return { state, attemptKind: 'primary_recommended', responses, assessedOn: day(onDay), confidence: null, examAttemptOn: null, ...extra };
}

function dueDay(s: RevisionSchedule): number | null {
  return s.nextDueOn === null ? null : daysBetween(ANCHOR, s.nextDueOn);
}

/** A perfect student who clears every level, one per event, and exits on Day 21 (D-02 Ex. 2, D-03 §3.5). */
const PERFECT_PATH: readonly (readonly [number, LuEvidenceResponse[]])[] = [
  [1, [q(1, true), q(1, true), q(2, true), q(2, true)]],
  [3, [q(1, true), q(2, true), q(3, true), q(3, true)]],
  [7, [q(3, true), q(3, true), q(4, true), q(4, true)]],
  [21, [q(3, true), q(3, true), q(4, true), q(4, true)]],
];

function runPath(path: readonly (readonly [number, LuEvidenceResponse[]])[], start: LuState = newLu(), params: ParameterSet = P): LuEvidenceResult[] {
  let state = start;
  return path.map(([onDay, responses]) => {
    const result = applyLuEvidence(event(state, onDay, responses), params);
    state = result.state;
    return result;
  });
}

function last<T>(items: readonly T[]): T {
  const item = items.at(-1);
  assert.ok(item !== undefined);
  return item;
}

describe('D-23 §2 exit transition (audit F1, EXIT-01/02, invariant 6)', () => {
  it('F1 regression: the event that reaches L4 exit leaves an exited schedule with no due date', () => {
    const results = runPath(PERFECT_PATH);
    assert.deepEqual(results.map((r) => r.state.mastery.level), [1, 2, 3, 4]);
    assert.deepEqual(results.map((r) => dueDay(r.state.schedule)), [3, 7, 21, null]);
    const exit = last(results);
    assert.equal(exit.exited, true);
    assert.ok(exit.mastery.outcome === 'applied' && exit.mastery.reasons.some((r) => r.code === 'MAS_EXITED'));
    assert.equal(exit.state.schedule.status, 'exited');
    assert.equal(exit.state.schedule.nextDueOn, null);
    assert.equal(exit.state.schedule.scheduledIntervalDays, null);
    assert.equal(exit.state.schedule.exitedOn, day(21));
    assert.equal(exit.schedule?.computation, null);
    validateRevisionSchedule(exit.state.schedule);
  });

  it('F1 root cause: the same Day-21 event without the exit flag would have scheduled Day 81', () => {
    const beforeExit = runPath(PERFECT_PATH.slice(0, 3));
    const exit = last(runPath(PERFECT_PATH));
    assert.ok(exit.retention.outcome === 'applied');
    const legacy = applyAssessmentToSchedule(
      {
        schedule: last(beforeExit).state.schedule,
        assessedOn: day(21),
        accuracy: exit.retention.evidence.accuracy,
        updatedHalfLifeDays: exit.retention.state.halfLifeDays,
        confidence: null,
        levelFourAttained: true,
        exitedThisEvent: false,
        examAttemptOn: null,
      },
      P,
    );
    assert.equal(dueDay(legacy.schedule), 81, 'the defect: an active schedule with a future due date');
  });

  it('an ordinary non-exit event equals the D-01 → D-03 → D-02 composition and keeps an active schedule', () => {
    const lu = newLu();
    const responses = [q(1, true), q(1, true), q(2, true), q(2, false)];
    const result = applyLuEvidence(event(lu, 1, responses), P);

    const r = applyRetentionEvidence(
      { state: lu.retention, status: 'active', attemptKind: 'primary_recommended', responses, assessedOn: day(1), scheduledIntervalDays: 1 },
      P,
    );
    assert.ok(r.outcome === 'applied');
    const m = applyMasteryEvidence(
      {
        state: lu.mastery,
        status: 'active',
        attemptKind: 'primary_recommended',
        responses,
        assessedOn: day(1),
        anchorOn: ANCHOR,
        retentionBefore: null,
        retentionAfter: r.state.demonstratedRetention,
      },
      P,
    );
    const s = applyAssessmentToSchedule(
      {
        schedule: lu.schedule,
        assessedOn: day(1),
        accuracy: r.evidence.accuracy,
        updatedHalfLifeDays: r.state.halfLifeDays,
        confidence: null,
        levelFourAttained: false,
        exitedThisEvent: false,
        examAttemptOn: null,
      },
      P,
    );
    assert.deepEqual(result.state, { retention: r.state, mastery: m.state, schedule: s.schedule });
    assert.equal(result.exited, false);
    assert.equal(result.state.schedule.status, 'active');
    // p = 0.75 < R_TARGET: H' = 3.106 × 0.9375 = 2.912, I_blend = 0.3·2 + 0.7·0.9375 = 1.26 → I = 1.
    assert.equal(result.state.schedule.stage, 1);
    assert.equal(dueDay(result.state.schedule), 2);
    assert.equal(result.state.schedule.scheduledIntervalDays, 1);
  });

  it('L4 cleared before Day 21: no exit, next review pulled to Day 21, exit on the Day-21 check', () => {
    const early = runPath([...PERFECT_PATH.slice(0, 3), [10, [q(4, true), q(4, true)]]]);
    const atTen = last(early);
    assert.equal(atTen.state.mastery.level, 4);
    assert.equal(atTen.exited, false);
    assert.ok(atTen.mastery.reasons.some((r) => r.code === 'MAS_EXIT_WAITING_DAY21'));
    assert.equal(atTen.state.schedule.status, 'active');
    assert.ok((dueDay(atTen.state.schedule) ?? Infinity) <= 21);
    const exit = applyLuEvidence(event(atTen.state, 21, [q(4, true)]), P);
    assert.equal(exit.exited, true);
    assert.equal(exit.state.schedule.nextDueOn, null);
  });

  it('D-02 rejects an exit report that D-03 could not have made', () => {
    const s7 = last(runPath(PERFECT_PATH.slice(0, 3))).state.schedule;
    const base = { schedule: s7, accuracy: 1, updatedHalfLifeDays: 100, confidence: null, exitedThisEvent: true, examAttemptOn: null };
    assert.throws(() => applyAssessmentToSchedule({ ...base, assessedOn: day(21), levelFourAttained: false }, P), InvalidInputError);
    assert.throws(() => applyAssessmentToSchedule({ ...base, assessedOn: day(20), levelFourAttained: true }, P), InvalidInputError);
    assert.throws(() => applyAssessmentToSchedule({ ...base, schedule: withStatus(s7, 'exited'), assessedOn: day(21), levelFourAttained: true }, P), InvalidInputError);
  });

  it('after exit: non-manual evidence changes nothing; manual revision updates D-01/D-03 but never re-activates', () => {
    const exited = last(runPath(PERFECT_PATH)).state;
    const frozen = applyLuEvidence(event(exited, 30, [q(4, false)]), P);
    assert.deepEqual(frozen.state, exited);
    assert.equal(frozen.schedule, null);

    const manual = applyLuEvidence(event(exited, 51, [q(3, true), q(3, false, { difficulty: 0.5 }), q(3, false, { difficulty: 0.5 }), q(3, false, { difficulty: 0.5 })], { attemptKind: 'manual_revision' }), P);
    assert.equal(manual.retention.outcome, 'applied');
    assert.ok(manual.retention.outcome === 'applied' && manual.retention.evidence.spacingFactor === null, 'p < R_TARGET uses no spacing factor');
    assertClose(manual.state.retention.demonstratedRetention ?? -1, 3 / 5.25);
    assert.equal(manual.exited, false);
    assert.deepEqual(manual.state.schedule, exited.schedule);
    assert.equal(manual.state.schedule.status, 'exited');
  });

  it('property: no event sequence ever leaves an exit with an active schedule, or re-activates an exited LU', () => {
    const responseArb = fc.record({ level: fc.constantFrom<QuestionLevel>(1, 2, 3, 4), right: fc.integer({ min: 0, max: 9 }) });
    const eventArb = fc.record({
      gap: fc.integer({ min: 0, max: 8 }),
      manual: fc.boolean(),
      responses: fc.array(responseArb, { minLength: 1, maxLength: 5 }),
    });
    let exits = 0;
    fc.assert(
      fc.property(fc.array(eventArb, { minLength: 1, maxLength: 24 }), (events) => {
        let state = newLu();
        let onDay = 0;
        for (const e of events) {
          onDay += e.gap;
          const wasExited = state.schedule.status === 'exited';
          const kind = wasExited && e.manual ? 'manual_revision' : 'primary_recommended';
          const result = applyLuEvidence(event(state, onDay, e.responses.map((r) => q(r.level, r.right < 8)), { attemptKind: kind }), P);
          if (result.exited) {
            exits++;
            assert.equal(result.state.schedule.status, 'exited');
            assert.equal(result.state.schedule.nextDueOn, null);
            assert.equal(result.state.schedule.scheduledIntervalDays, null);
            assert.ok(onDay >= P.interval.minCycleDays);
          }
          if (wasExited) assert.equal(result.state.schedule.status, 'exited', 'only re-entry re-activates');
          validateRevisionSchedule(result.state.schedule);
          state = result.state;
        }
      }),
      { seed: PROPERTY_SEED, numRuns: 400 },
    );
    assert.ok(exits > 0, 'non-vacuity: the seeded sequences reach exit');
  });
});

describe('D-23 §1 persisted scheduled interval (audit Q-28)', () => {
  const nominal = (): LuEvidenceResponse[] => recall(9, 1); // p = 0.90

  it('initialization: a new cycle has I_sched = 1 (Day 0 → Day 1); Day-0 evidence keeps it (C2)', () => {
    const lu = newLu();
    assert.equal(lu.schedule.scheduledIntervalDays, 1);
    const day0 = applyLuEvidence(event(lu, 0, nominal(), { attemptKind: 'post_log' }), P);
    assert.equal(day0.state.schedule.scheduledIntervalDays, 1);
    assert.equal(dueDay(day0.state.schedule), 1);
  });

  it('ordinary scheduling: I_sched is the computed interval of each review (nominal 2, 4, 10)', () => {
    const results = runPath([[1, nominal()], [3, nominal()], [7, nominal()]]);
    assert.deepEqual(results.map((r) => r.state.schedule.scheduledIntervalDays), [2, 4, 10]);
    assert.deepEqual(results.map((r) => dueDay(r.state.schedule)), [3, 7, 17]);
    // D-01 consumed the persisted value: every review on time → B = 1.
    assert.deepEqual(results.map((r) => (r.retention.outcome === 'applied' ? r.retention.evidence.spacingFactor : null)), [1, 1, 1]);
  });

  it('example A (C3): a failing same-day retry pulls the due date to tomorrow, I_sched stays 10, the next review has B = 0.5', () => {
    const day7 = last(runPath([[1, nominal()], [3, nominal()], [7, nominal()]]));
    const retry = applyLuEvidence(event(day7.state, 7, recall(1, 4), { attemptKind: 'retry' }), P);
    assert.equal(retry.state.schedule.stage, 0);
    assert.equal(dueDay(retry.state.schedule), 8);
    assert.equal(retry.state.schedule.scheduledIntervalDays, 10);
    const day8 = applyLuEvidence(event(retry.state, 8, nominal()), P);
    assert.ok(day8.retention.outcome === 'applied');
    assert.equal(day8.retention.evidence.spacingFactor, 0.5);
  });

  it('example C (C7): re-logged learning pulls the due date, I_sched stays 4, the next review has B = 0.5', () => {
    const day3 = last(runPath([[1, nominal()], [3, nominal()]]));
    assert.equal(day3.state.schedule.scheduledIntervalDays, 4);
    const relearn = applyRelearnToSchedule(day3.state.schedule, day(4), P);
    assert.equal(dueDay(relearn.schedule), 5);
    assert.equal(relearn.schedule.scheduledIntervalDays, 4);
    const day5 = applyLuEvidence(event({ ...day3.state, schedule: relearn.schedule }, 5, nominal()), P);
    assert.ok(day5.retention.outcome === 'applied');
    assert.equal(day5.retention.evidence.spacingFactor, 0.5);
  });

  it('example B (C6, calibration off): Day 12 computes I = 23, C6 pulls the review to Day 21, I_sched stays 23 → B = 0.5', () => {
    // D-02 Example 6: the perfect student (4/4) on Days 1, 4, 12; D-03 reports L4 attained on Day 12.
    let retention = createRetentionState(ANCHOR, CAL_OFF);
    let schedule = createRevisionSchedule(ANCHOR, CAL_OFF).schedule;
    for (const [onDay, l4] of [[1, false], [4, false], [12, true]] as const) {
      const r = applyRetentionEvidence(
        { state: retention, status: 'active', attemptKind: 'primary_recommended', responses: recall(4, 0), assessedOn: day(onDay), scheduledIntervalDays: schedule.scheduledIntervalDays },
        CAL_OFF,
      );
      assert.ok(r.outcome === 'applied');
      const s = applyAssessmentToSchedule(
        { schedule, assessedOn: day(onDay), accuracy: r.evidence.accuracy, updatedHalfLifeDays: r.state.halfLifeDays, confidence: null, levelFourAttained: l4, exitedThisEvent: false, examAttemptOn: null },
        CAL_OFF,
      );
      retention = r.state;
      schedule = s.schedule;
      if (onDay === 12) {
        assert.equal(s.computation?.intervalDays, 23);
        assert.ok(s.reasons.some((x) => x.code === 'SCH_EXIT_CONFIRMATION'));
      }
    }
    assert.equal(dueDay(schedule), 21);
    assert.equal(schedule.scheduledIntervalDays, 23);
    const atTwentyOne = applyRetentionEvidence(
      { state: retention, status: 'active', attemptKind: 'primary_recommended', responses: recall(4, 0), assessedOn: day(21), scheduledIntervalDays: schedule.scheduledIntervalDays },
      CAL_OFF,
    );
    assert.ok(atTwentyOne.outcome === 'applied');
    assert.equal(atTwentyOne.evidence.spacingFactor, 0.5);
  });

  it('a late review keeps I_sched and earns B > 1 (D-01 Example 2: Day 6 vs I_sched 2 → B = 1.5)', () => {
    const day1 = last(runPath([[1, nominal()]]));
    const day6 = applyLuEvidence(event(day1.state, 6, recall(4, 0)), P);
    assert.ok(day6.retention.outcome === 'applied');
    assert.equal(day6.retention.evidence.spacingFactor, 1.5);
    assertClose(day6.state.retention.halfLifeDays, 24.850, 1e-3);
  });

  it('validation: an active schedule needs I_sched; exited/inactive ones must not have it', () => {
    const lu = newLu().schedule;
    assert.throws(() => validateRevisionSchedule({ ...lu, scheduledIntervalDays: null }), InvalidInputError);
    assert.throws(() => validateRevisionSchedule({ ...lu, scheduledIntervalDays: 1.5 }), InvalidInputError);
    assert.throws(() => validateRevisionSchedule({ ...withStatus(lu, 'exited'), scheduledIntervalDays: 3 }), InvalidInputError);
    assert.throws(() => validateRevisionSchedule({ ...withStatus(lu, 'exited'), exitedOn: null }), InvalidInputError);
    assert.throws(() => validateRevisionSchedule({ ...lu, exitedOn: day(3) }), InvalidInputError);
    assert.throws(() => validateRevisionSchedule({ ...lu, cycle: 0 }), InvalidInputError);
  });
});

describe('D-23 §2 pipeline boundaries', () => {
  it('baseline: D-01 not applied, so the schedule is unchanged; D-03 applies at half weight, never L4', () => {
    const lu = newLu();
    const result = applyLuEvidence(event(lu, 0, [q(1, true), q(4, true)], { attemptKind: 'baseline' }), P);
    assert.equal(result.retention.outcome, 'not_applied');
    assert.equal(result.schedule, null);
    assert.deepEqual(result.state.schedule, lu.schedule);
    assert.equal(result.state.mastery.windows[1][0]?.weight, 0.5);
    assert.deepEqual(result.state.mastery.windows[4], []);
  });

  it('inactive LUs and GDL attempts are deferred and rejected (SYL-03, D-07)', () => {
    const lu = newLu();
    assert.throws(() => applyLuEvidence(event({ ...lu, schedule: withStatus(lu.schedule, 'inactive') }, 1, [q(1, true)]), P), /deferred/);
    assert.throws(() => applyLuEvidence(event(lu, 1, [q(1, true)], { attemptKind: 'gdl' }), P), /deferred/);
  });

  it('rejects evidence dated before the cycle anchor or before the last assessment', () => {
    const lu = newLu(day(5));
    assert.throws(() => applyLuEvidence(event(lu, 4, [q(1, true)]), P), InvalidInputError);
    const after = applyLuEvidence(event(lu, 7, [q(1, true)]), P).state;
    assert.throws(() => applyLuEvidence(event(after, 6, [q(1, true)]), P), InvalidInputError);
  });
});

describe('D-23 §3 re-entry after exit (audit Q-29, EXIT-04)', () => {
  const exitedLu = (): LuState => last(runPath(PERFECT_PATH)).state;
  /** Manual revision on Day 51 shows weakness (p ≈ 0.31 < 0.35), then the student confirms on Day 52. */
  const weakManual = (): LuState =>
    applyLuEvidence(
      event(exitedLu(), 51, [q(3, true, { firstTime: false }), ...Array.from({ length: 3 }, () => q(3, false, { difficulty: 0.5, firstTime: false }))], { attemptKind: 'manual_revision' }),
      P,
    ).state;

  it('starts a fresh cycle: anchor = confirmation date, stage 0, due Day 1, I_sched = 1, cycle 2', () => {
    const before = weakManual();
    const result = reenterRetentionCycle({ state: before, confirmedOn: day(52) }, P);
    assert.deepEqual(result.state.schedule, {
      anchorOn: day(52),
      cycle: 2,
      stage: 0,
      nextDueOn: day(53),
      scheduledIntervalDays: 1,
      lastAssessedOn: null,
      status: 'active',
      exitedOn: null,
    });
    assert.deepEqual(result.reasons.map((r) => r.code), ['SCH_FIRST_REVIEW_DAY1']);
  });

  it('preserves D-01 D and H (and W_cum, C_cum, t_last) exactly; nothing is backdated', () => {
    const before = weakManual();
    const result = reenterRetentionCycle({ state: before, confirmedOn: day(52) }, P);
    assert.equal(result.state.retention, before.retention);
    assertClose(result.state.retention.demonstratedRetention ?? -1, 3 / 5.25);
    assertClose(result.state.retention.halfLifeDays, 125.8045, 1e-3);
    assert.equal(result.state.retention.lastEvidenceOn, day(51));
    validateRetentionState(result.state.retention, P.retention);
  });

  it('starts a fresh D-03 mastery cycle from the initial state', () => {
    const before = weakManual();
    assert.equal(before.mastery.level, 4);
    const result = reenterRetentionCycle({ state: before, confirmedOn: day(52) }, P);
    assert.deepEqual(result.state.mastery, createMasteryState());
  });

  it('fresh scheduling: the first review (new Day 1) uses I_sched = 1 against the preserved t_last; ceilings apply again', () => {
    const reentered = reenterRetentionCycle({ state: weakManual(), confirmedOn: day(52) }, P).state;
    const first = applyLuEvidence(event(reentered, 53, [q(1, true), q(1, true), q(2, true), q(2, true)]), P);
    assert.ok(first.retention.outcome === 'applied');
    assert.equal(first.retention.evidence.elapsedDays, 2, 'Δt from the preserved t_last (Day 51)');
    assert.equal(first.retention.evidence.spacingFactor, 1.5);
    assert.equal(first.state.retention.halfLifeDays, P.retention.halfLifeMaxDays);
    assertClose(first.state.retention.demonstratedRetention ?? -1, (2 * (3 / 5.25) + 4) / 6);
    assert.equal(first.state.schedule.stage, 1);
    assert.equal(first.state.mastery.level, 1);
    // Without the ceiling I would be 60 (C5); the new cycle's Day-3 checkpoint caps it at 2 (C5a).
    assert.equal(first.state.schedule.nextDueOn, day(55));
    assert.equal(first.state.schedule.scheduledIntervalDays, 2);
    assert.ok(first.schedule?.reasons.some((r) => r.code === 'SCH_CALIBRATION_CHECKPOINT'));
  });

  it('Day-21 minimum applies again from the new anchor: L4 re-cleared on new Day 10 waits for new Day 21', () => {
    const reentered = reenterRetentionCycle({ state: weakManual(), confirmedOn: day(52) }, P).state;
    const newDay = (n: number): number => 52 + n;
    const results = runPath(
      [
        [newDay(1), [q(1, true), q(1, true), q(2, true), q(2, true)]],
        [newDay(3), [q(1, true), q(2, true), q(3, true), q(3, true)]],
        [newDay(7), [q(3, true), q(3, true), q(4, true), q(4, true)]],
        [newDay(10), [q(4, true), q(4, true)]],
        [newDay(15), [q(4, true)]],
      ],
      reentered,
    );
    assert.deepEqual(results.map((r) => r.state.mastery.level), [1, 2, 3, 4, 4]);
    assert.ok(results.every((r) => !r.exited));
    for (const r of results) assert.ok((dueDay(r.state.schedule) ?? Infinity) <= newDay(21), 'never past the new Day 21');
    const exit = applyLuEvidence(event(last(results).state, newDay(21), [q(4, true)]), P);
    assert.equal(exit.exited, true);
    assert.equal(exit.state.schedule.nextDueOn, null);
    assert.equal(exit.state.schedule.exitedOn, day(newDay(21)));
    assert.equal(exit.state.schedule.cycle, 2);
  });

  it('subsequent evidence dated before the new anchor is rejected', () => {
    const reentered = reenterRetentionCycle({ state: weakManual(), confirmedOn: day(52) }, P).state;
    assert.throws(() => applyLuEvidence(event(reentered, 51, [q(1, true)]), P), InvalidInputError);
  });

  it('re-entry is explicit: only an exited LU, never before its exit date, last evidence or last mastery event', () => {
    const exited = exitedLu();
    assert.throws(() => reenterRetentionCycle({ state: newLu(), confirmedOn: day(30) }, P), /Only an exited LU/);
    assert.throws(() => reenterRetentionCycle({ state: { ...exited, schedule: withStatus(exited.schedule, 'inactive') }, confirmedOn: day(30) }, P), /Only an exited LU/);
    assert.throws(() => reenterRetentionCycle({ state: exited, confirmedOn: day(20) }, P), /exit date/);
    assert.throws(() => reenterRetentionCycle({ state: weakManual(), confirmedOn: day(50) }, P), /last retention evidence/);
    assert.equal(reenterRetentionCycle({ state: exited, confirmedOn: day(21) }, P).state.schedule.anchorOn, day(21));
  });
});

describe('runtime date validation at module boundaries (audit F3)', () => {
  const forged = (value: string): LocalDate => value as LocalDate;

  it('invalid dates cannot enter retention, mastery, schedule or pipeline state', () => {
    assert.throws(() => createRetentionState(forged('2026-13-45'), P), InvalidInputError);
    assert.throws(() => createRevisionSchedule(forged('abc'), P), InvalidInputError);
    const lu = newLu();
    assert.throws(() => validateRetentionState({ ...lu.retention, lastEvidenceOn: forged('abc') }, P.retention), InvalidInputError);
    assert.throws(() => validateRevisionSchedule({ ...lu.schedule, nextDueOn: forged('2026-02-30') }), InvalidInputError);
    assert.throws(
      () =>
        applyMasteryEvidence(
          { state: createMasteryState(), status: 'active', attemptKind: 'baseline', responses: [q(1, true)], assessedOn: forged('2026-13-45'), anchorOn: ANCHOR, retentionBefore: null, retentionAfter: null },
          P,
        ),
      InvalidInputError,
    );
    assert.throws(() => applyLuEvidence({ ...event(lu, 1, [q(1, true)]), assessedOn: forged('abc') }, P), InvalidInputError);
    assert.throws(() => reenterRetentionCycle({ state: last(runPath(PERFECT_PATH)).state, confirmedOn: forged('2026-13-45') }, P), InvalidInputError);
  });
});

describe('Q-43: exit on Day 21 on the 1/3/7/21 ladder (D-03 A4 removed, D-23)', () => {
  /** N_MIN first-time answers at the selection target only (D-26: candidates above level + 1 are excluded). */
  const [n1, n2, n3, n4] = P.mastery.minWeightedEvidence;
  const at = (level: QuestionLevel, n: number, wrong = 0): LuEvidenceResponse[] => [
    ...Array.from({ length: n - wrong }, () => q(level, true)),
    ...Array.from({ length: wrong }, () => q(level, false)),
  ];
  const throughDay7 = (): LuState => {
    let lu = newLu();
    for (const [onDay, responses, level, nextDue] of [
      [1, at(1, n1), 1, 3],
      [3, at(2, n2), 2, 7],
      [7, at(3, n3), 3, 21],
    ] as const) {
      const result = applyLuEvidence(event(lu, onDay, [...responses]), P);
      assert.equal(result.state.mastery.level, level, `Day ${onDay}: level`);
      assert.equal(dueDay(result.state.schedule), nextDue, `Day ${onDay}: next review`);
      assert.equal(result.exited, false);
      lu = result.state;
    }
    return lu;
  };

  it('Q-43 MAS-02 MAS-04 EXIT-01: a strong student reaches L1, L2, L3, L4 on Days 1, 3, 7, 21 and exits on Day 21 with 3 first-time L4 answers', () => {
    assert.equal(n4, 3);
    const day21 = applyLuEvidence(event(throughDay7(), 21, at(4, n4)), P);
    assert.equal(day21.state.mastery.level, 4);
    assert.equal(day21.exited, true);
    assert.equal(day21.state.schedule.status, 'exited');
    assert.equal(day21.state.schedule.nextDueOn, null);
  });

  it('Q-43 MAS-04 A2 E3: no exit on Day 21 when the L4 answers miss the bar (2 of 3 correct: smoothed accuracy 0.60 < 0.70)', () => {
    // Raw accuracy is 2/3 ≈ 0.67, but A2 uses Laplace-smoothed accuracy (D-03 §3.3), one phantom right and one
    // phantom wrong: (2 + 1) / (3 + 2) = 0.60. Weights are all 1 (official PYQs mapped to one LU); it is the smoothing.
    const day21 = applyLuEvidence(event(throughDay7(), 21, at(4, n4, 1)), P);
    assertClose(levelWindowStats(day21.state.mastery.windows[4]).smoothedAccuracy, (2 + 1) / (3 + 2));
    assert.equal(day21.state.mastery.level, 3);
    assert.equal(day21.exited, false);
    assert.equal(day21.state.schedule.status, 'active');
  });
});

describe('Q-45: one mastery level per LU per local day through the pipeline (D-23)', () => {
  it('Q-45 DEBT-03: a primary and a backlog quiz on the same day raise the LU by one level only', () => {
    let lu = newLu();
    lu = applyLuEvidence(event(lu, 1, [q(1, true), q(1, true)]), P).state;
    assert.equal(lu.mastery.level, 1);

    const primary = applyLuEvidence(event(lu, 3, [q(2, true), q(2, true)]), P);
    assert.equal(primary.state.mastery.level, 2);
    const backlog = applyLuEvidence(event(primary.state, 3, [q(3, true), q(3, true), q(3, true)], { attemptKind: 'debt_clearing' }), P);
    assert.equal(backlog.state.mastery.level, 2, 'the backlog quiz meets L3 but the LU already advanced today');
    assert.equal(backlog.state.mastery.lastAdvancedOn, day(3));
    assert.equal(backlog.state.mastery.windows[3].length, 3);
  });

  it('Q-45 Q-29: re-entry resets lastAdvancedOn with the rest of mastery', () => {
    const exited = last(runPath(PERFECT_PATH)).state;
    assert.notEqual(exited.mastery.lastAdvancedOn, null);
    const reentered = reenterRetentionCycle({ state: exited, confirmedOn: day(40) }, P);
    assert.equal(reentered.state.mastery.lastAdvancedOn, null);
  });
});
