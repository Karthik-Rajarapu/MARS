/** D-02 §12 invariants as property tests over random event sequences (fixed seed, D-22). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { PARAMETER_SET_V2 as P, type ParameterSet } from '../src/parameters.ts';
import {
  applyAssessmentToSchedule,
  applyRelearnToSchedule,
  createRevisionSchedule,
  type RevisionSchedule,
  type ScheduleAssessmentInput,
  type ScheduleUpdate,
} from '../src/scheduling/interval.ts';
import { addDays, daysBetween, toDayNumber } from '../src/time/local-date.ts';
import { ANCHOR, PROPERTY_SEED, withStatus } from './support.ts';

const CAL_OFF: ParameterSet = { ...P, version: 'test-calibration-off', interval: { ...P.interval, calibrationMode: false } };

interface Event {
  readonly gap: number; // days after the previous event (0 = same local day)
  readonly accuracy: number;
  readonly halfLife: number;
  readonly confidence: number | null;
  readonly levelFourAttained: boolean;
}

const eventArb: fc.Arbitrary<Event> = fc.record({
  gap: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 40 })),
  accuracy: fc.oneof(fc.double({ min: 0, max: 1, noNaN: true }), fc.constantFrom(0, 0.35, 0.8, 1)),
  halfLife: fc.double({ min: 1, max: 365, noNaN: true }),
  confidence: fc.option(fc.double({ min: 0, max: 1, noNaN: true }), { nil: null }),
  levelFourAttained: fc.boolean(),
});

const sequenceArb = fc.record({
  events: fc.array(eventArb, { minLength: 1, maxLength: 25 }),
  calibration: fc.boolean(),
});

interface Observed {
  readonly before: RevisionSchedule;
  readonly input: ScheduleAssessmentInput;
  readonly after: ScheduleUpdate;
}

/** Runs a sequence of assessment events, recording each transition. */
function run(events: readonly Event[], params: ParameterSet): Observed[] {
  let schedule = createRevisionSchedule(ANCHOR, params).schedule;
  let on = ANCHOR;
  const observed: Observed[] = [];
  for (const e of events) {
    on = addDays(on, e.gap);
    const input: ScheduleAssessmentInput = {
      schedule,
      assessedOn: on,
      accuracy: e.accuracy,
      updatedHalfLifeDays: e.halfLife,
      confidence: e.confidence,
      levelFourAttained: e.levelFourAttained,
      exitedThisEvent: false,
      examAttemptOn: null,
    };
    const after = applyAssessmentToSchedule(input, params);
    observed.push({ before: schedule, input, after });
    schedule = after.schedule;
  }
  return observed;
}

function dueNumber(s: RevisionSchedule): number {
  assert.ok(s.nextDueOn !== null);
  return toDayNumber(s.nextDueOn);
}

const RUNS = { seed: PROPERTY_SEED, numRuns: 500 };

function forEachObserved(check: (o: Observed, params: ParameterSet) => void): void {
  fc.assert(
    fc.property(sequenceArb, ({ events, calibration }) => {
      const params = calibration ? P : CAL_OFF;
      for (const o of run(events, params)) check(o, params);
    }),
    RUNS,
  );
}

function isFirstOfDay(o: Observed): boolean {
  return o.before.lastAssessedOn !== o.input.assessedOn;
}

describe('D-02 §12 invariants (property-based)', () => {
  it('2: 1 ≤ I ≤ 60 (integer) and stage ∈ {0,1,2,3}', () => {
    forEachObserved((o) => {
      assert.ok([0, 1, 2, 3].includes(o.after.schedule.stage));
      const c = o.after.computation;
      if (c !== null) {
        assert.ok(Number.isInteger(c.intervalDays) && c.intervalDays >= 1 && c.intervalDays <= 60);
      }
    });
  });

  it('3: before rounding, I_blend lies between I_raw and I_adapt', () => {
    forEachObserved((o) => {
      const c = o.after.computation;
      if (c === null) return;
      const lo = Math.min(c.rawIntervalDays, c.adaptiveIntervalDays);
      const hi = Math.max(c.rawIntervalDays, c.adaptiveIntervalDays);
      const eps = 1e-12 * Math.max(1, hi);
      assert.ok(c.blendedIntervalDays >= lo - eps && c.blendedIntervalDays <= hi + eps);
    });
  });

  it('4: p < 0.35 ⇒ stage 0 and I = 1 on every interval-computing event, including same-day ones (Q-21)', () => {
    forEachObserved((o, params) => {
      const c = o.after.computation;
      if (c === null || o.input.accuracy >= params.assessment.qualifyingScore) return;
      assert.equal(c.intervalDays, 1);
      assert.equal(o.after.schedule.stage, 0);
    });
  });

  it('5: at most one step per local day; a same-day non-first event never advances (it keeps or resets)', () => {
    forEachObserved((o, params) => {
      if (isFirstOfDay(o)) {
        assert.ok(o.after.schedule.stage <= o.before.stage + 1);
      } else if (o.input.accuracy >= params.assessment.qualifyingScore) {
        assert.equal(o.after.schedule.stage, o.before.stage);
      } else {
        assert.equal(o.after.schedule.stage, 0);
      }
    });
  });

  it('5: over a whole sequence, the stage never exceeds the number of distinct assessment days', () => {
    fc.assert(
      fc.property(sequenceArb, ({ events, calibration }) => {
        const params = calibration ? P : CAL_OFF;
        const days = new Set<string>();
        for (const o of run(events, params)) {
          if (o.input.assessedOn !== ANCHOR) days.add(o.input.assessedOn);
          assert.ok(o.after.schedule.stage <= days.size);
        }
      }),
      RUNS,
    );
  });

  it('6: same-day non-first evidence can only move next_due earlier', () => {
    forEachObserved((o) => {
      if (!isFirstOfDay(o)) assert.ok(dueNumber(o.after.schedule) <= dueNumber(o.before));
    });
  });

  it('8: confidence can shorten intervals and never lengthens them', () => {
    forEachObserved((o, params) => {
      const without = applyAssessmentToSchedule({ ...o.input, confidence: null }, params);
      assert.ok(dueNumber(o.after.schedule) <= dueNumber(without.schedule));
    });
  });

  it('10: identical inputs give identical schedules on replay', () => {
    fc.assert(
      fc.property(sequenceArb, ({ events, calibration }) => {
        const params = calibration ? P : CAL_OFF;
        assert.deepEqual(run(events, params), run(events, params));
      }),
      { seed: PROPERTY_SEED, numRuns: 200 },
    );
  });

  it('11: in calibration mode, next_due ≤ anchor + next uncovered checkpoint', () => {
    forEachObserved((o, params) => {
      if (!params.interval.calibrationMode || o.after.computation === null) return;
      const offset = daysBetween(ANCHOR, o.input.assessedOn);
      const next = params.interval.checkpointDays.filter((k) => k > offset);
      if (next.length === 0) return;
      const k = Math.min(...next);
      assert.ok(dueNumber(o.after.schedule) <= toDayNumber(addDays(ANCHOR, k)));
    });
  });

  it('C2: Day-0 evidence never moves next_due off Day 1', () => {
    forEachObserved((o) => {
      if (o.input.assessedOn === ANCHOR) assert.equal(dueNumber(o.after.schedule), toDayNumber(addDays(ANCHOR, 1)));
    });
  });

  it('6/C7: re-logged learning only moves next_due earlier, to at most the next day', () => {
    fc.assert(
      fc.property(sequenceArb, fc.integer({ min: 0, max: 60 }), ({ events, calibration }, logGap) => {
        const params = calibration ? P : CAL_OFF;
        const observed = run(events, params);
        const last = observed.at(-1);
        if (last === undefined) return;
        const s = last.after.schedule;
        const loggedOn = addDays(last.input.assessedOn, logGap);
        const after = applyRelearnToSchedule(s, loggedOn, params).schedule;
        assert.ok(dueNumber(after) <= dueNumber(s));
        assert.ok(dueNumber(after) <= toDayNumber(addDays(loggedOn, 1)));
        assert.equal(after.stage, s.stage);
      }),
      RUNS,
    );
  });

  it('9: exited and inactive LUs never get a due date from evidence', () => {
    fc.assert(
      fc.property(eventArb, fc.constantFrom('exited' as const, 'inactive' as const), (e, status) => {
        const s = withStatus(createRevisionSchedule(ANCHOR, P).schedule, status);
        const u = applyAssessmentToSchedule(
          { schedule: s, assessedOn: addDays(ANCHOR, e.gap), accuracy: e.accuracy, updatedHalfLifeDays: e.halfLife, confidence: e.confidence, levelFourAttained: e.levelFourAttained, exitedThisEvent: false, examAttemptOn: null },
          P,
        );
        assert.equal(u.schedule.nextDueOn, null);
        assert.equal(u.schedule.scheduledIntervalDays, null);
      }),
      RUNS,
    );
  });

  it('Q-28 / inv. 14: I_sched is the interval of the last first-of-day computing event; C3 never changes it', () => {
    fc.assert(
      fc.property(sequenceArb, ({ events, calibration }) => {
        const params = calibration ? P : CAL_OFF;
        let expected = createRevisionSchedule(ANCHOR, params).schedule.scheduledIntervalDays;
        assert.equal(expected, 1);
        for (const o of run(events, params)) {
          const firstOfDay = o.before.lastAssessedOn !== o.input.assessedOn;
          if (o.after.computation !== null && firstOfDay) expected = o.after.computation.intervalDays;
          assert.equal(o.after.schedule.scheduledIntervalDays, expected);
          assert.ok(o.after.schedule.nextDueOn !== null);
        }
      }),
      RUNS,
    );
  });
});
