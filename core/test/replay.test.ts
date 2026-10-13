/**
 * Golden replay tests (TECHNICAL_ARCHITECTURE §3.5, §7; audit F8). Each committed fixture is replayed
 * through the real core and compared step by step with hand-derived expectations. Replaying twice must
 * give identical results (reproducibility).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyLuEvidence, reenterRetentionCycle, type LuState } from '../src/evidence/evidence.ts';
import { createMasteryState } from '../src/mastery/mastery.ts';
import { PARAMETER_SET_V1 as P } from '../src/parameters.ts';
import { createRetentionState } from '../src/retention/retention.ts';
import { createRevisionSchedule } from '../src/scheduling/interval.ts';
import { daysBetween, type LocalDate } from '../src/time/local-date.ts';
import { ENGINE_VERSION } from '../src/version.ts';
import { REPLAY_FIXTURES, type ReplayFixture, type ReplayStep } from './fixtures/replay-fixtures.ts';
import { ANCHOR, assertClose, day } from './support.ts';

/** What one step produced, in the fixture's terms. */
interface Observed {
  readonly state: LuState;
  readonly exited: boolean;
  readonly retentionOutcome: 'applied' | 'not_applied';
  readonly accuracy: number | null;
  readonly spacing: number | null;
  readonly retentionCodes: readonly string[];
  readonly masteryCodes: readonly string[];
  readonly scheduleCodes: readonly string[] | null;
  readonly versions: readonly { readonly parameterSetVersion: string; readonly engineVersion: string }[];
}

const offset = (date: LocalDate | null): number | null => (date === null ? null : daysBetween(ANCHOR, date));

function runStep(state: LuState, step: ReplayStep): Observed {
  if (step.op === 'reenter') {
    const result = reenterRetentionCycle({ state, confirmedOn: day(step.onDay) }, P);
    return {
      state: result.state,
      exited: false,
      retentionOutcome: 'not_applied',
      accuracy: null,
      spacing: null,
      retentionCodes: [],
      masteryCodes: [],
      scheduleCodes: result.reasons.map((r) => r.code),
      versions: [result],
    };
  }
  const result = applyLuEvidence(
    { state, attemptKind: step.kind, responses: step.responses, assessedOn: day(step.onDay), confidence: null, examAttemptOn: null },
    P,
  );
  const applied = result.retention.outcome === 'applied' ? result.retention.evidence : null;
  return {
    state: result.state,
    exited: result.exited,
    retentionOutcome: result.retention.outcome,
    accuracy: applied?.accuracy ?? null,
    spacing: applied?.spacingFactor ?? null,
    retentionCodes: result.retention.reasons.map((r) => r.code),
    masteryCodes: result.mastery.reasons.map((r) => r.code),
    scheduleCodes: result.schedule === null ? null : result.schedule.reasons.map((r) => r.code),
    versions: [result, result.retention, result.mastery, ...(result.schedule === null ? [] : [result.schedule])],
  };
}

function replay(fixture: ReplayFixture): Observed[] {
  let state: LuState = { retention: createRetentionState(ANCHOR, P), mastery: createMasteryState(), schedule: createRevisionSchedule(ANCHOR, P).schedule };
  return fixture.steps.map((step) => {
    const observed = runStep(state, step);
    state = observed.state;
    return observed;
  });
}

function check(step: ReplayStep, o: Observed): void {
  const e = step.expect;
  const at = (what: string): string => `${step.label} — ${what}`;
  assert.equal(o.exited, e.exited, at('exited'));

  assert.equal(o.retentionOutcome, e.retention.outcome, at('retention outcome'));
  const d = o.state.retention.demonstratedRetention;
  if (e.retention.demonstrated === null) assert.equal(d, null, at('D'));
  else assertClose(d ?? Number.NaN, e.retention.demonstrated, 1e-9, at('D'));
  assertClose(o.state.retention.halfLifeDays, e.retention.halfLife, 1e-9, at('H'));
  if (e.retention.accuracy !== undefined) assertClose(o.accuracy ?? Number.NaN, e.retention.accuracy, 1e-9, at('p'));
  if (e.retention.spacing !== undefined) assert.equal(o.spacing, e.retention.spacing, at('B'));
  assert.deepEqual(o.retentionCodes, e.retention.codes, at('retention reasons'));

  assert.equal(o.state.mastery.level, e.mastery.level, at('mastery level'));
  assert.deepEqual(o.masteryCodes, e.mastery.codes, at('mastery reasons'));

  const s = o.state.schedule;
  assert.equal(s.status, e.schedule.status, at('schedule status'));
  assert.equal(offset(s.anchorOn), e.schedule.anchorDay, at('anchor'));
  assert.equal(s.cycle, e.schedule.cycle, at('cycle'));
  assert.equal(s.stage, e.schedule.stage, at('stage'));
  assert.equal(offset(s.nextDueOn), e.schedule.nextDueDay, at('next due'));
  assert.equal(s.scheduledIntervalDays, e.schedule.scheduledInterval, at('I_sched'));
  assert.equal(offset(s.exitedOn), e.schedule.exitedOnDay, at('exit date'));
  assert.deepEqual(o.scheduleCodes, e.schedule.codes, at('schedule reasons'));
  // F1 / D-23 invariant 1: an exited schedule never carries a due date or an interval.
  if (s.status !== 'active') assert.ok(s.nextDueOn === null && s.scheduledIntervalDays === null, at('no due date when not active'));

  for (const v of o.versions) {
    assert.equal(v.parameterSetVersion, P.version, at('parameterSetVersion'));
    assert.equal(v.engineVersion, ENGINE_VERSION, at('engineVersion'));
  }
}

describe('golden replay fixtures (audit F8, D-22 tolerance 1e-9)', () => {
  for (const fixture of REPLAY_FIXTURES) {
    describe(fixture.name, () => {
      it('was derived for the current engine and parameter set (re-derive and bump on any behavior change)', () => {
        assert.equal(fixture.engineVersion, ENGINE_VERSION);
        assert.equal(fixture.parameterSetVersion, P.version);
      });

      it('replays step by step to the hand-derived values, statuses, dates and reason codes', () => {
        const observed = replay(fixture);
        fixture.steps.forEach((step, i) => {
          const o = observed[i];
          assert.ok(o !== undefined);
          check(step, o);
        });
      });

      it('replaying the same facts gives identical results (reproducibility)', () => {
        assert.deepEqual(replay(fixture), replay(fixture));
      });
    });
  }

  it('non-vacuity: the fixtures cover an exit, a regression, a ladder reset, a re-entry and a second-cycle exit', () => {
    const steps = REPLAY_FIXTURES.flatMap((f) => f.steps);
    assert.ok(steps.some((s) => s.expect.exited && s.expect.schedule.cycle === 1));
    assert.ok(steps.some((s) => s.expect.exited && s.expect.schedule.cycle === 2));
    assert.ok(steps.some((s) => s.expect.mastery.codes.includes('MAS_REGRESSED')));
    assert.ok(steps.some((s) => s.expect.schedule.codes?.includes('SCH_LADDER_RESET') === true));
    assert.ok(steps.some((s) => s.op === 'reenter'));
  });
});
