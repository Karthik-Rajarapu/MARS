// D-01 §5 boundary conditions, §6 minimum-data behavior, and D-01 state transitions.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DomainValidationError,
  PARAMETERS_V1,
  addDays,
  demonstratedRetention,
  freezeRetentionAtExit,
  initialRetentionState,
  learningUnitId,
  localDate,
  predictedRecall,
  updateRetention,
} from '../../src/index.js';
import type { ParameterSet, RetentionState } from '../../src/index.js';
import { LU, closeTo, event, response, responses } from '../support/retention.js';

const P = PARAMETERS_V1;
const DAY0 = localDate(2026, 10, 1);
const day = (n: number) => addDays(DAY0, n);
const codes = (result: { reasons: readonly { code: string }[] }) => result.reasons.map((r) => r.code);
const failsWith = (code: string) => (error: unknown) => error instanceof DomainValidationError && error.code === code;

/** A state that already has evidence (D = 0.9, H = 2·H0, t_last = Day 1). */
function assessed(): RetentionState {
  return updateRetention(initialRetentionState(LU, DAY0, P), event(day(1), 1, responses(9, 10, 0)), P).value.state;
}

describe('D-01 §5 growth-factor boundaries', () => {
  it('p = R_TARGET exactly ⇒ G = 1, H unchanged (RET_HELD)', () => {
    const before = assessed();
    const result = updateRetention(before, event(day(3), 2, responses(4, 5, 0)), P); // p = 4/5 = 0.8
    assert.equal(result.value.event?.accuracy, 0.8);
    assert.ok(closeTo(result.value.event?.growthFactor ?? null, 1, 'G'));
    assert.ok(closeTo(result.value.state.halfLifeDays, before.halfLifeDays, 'H′'));
    assert.deepEqual(codes(result), ['RET_HELD']);
  });

  it('p = 1 on time ⇒ G = G_MAX = 3', () => {
    const result = updateRetention(assessed(), event(day(3), 2, responses(4, 4, 0.5)), P);
    assert.ok(closeTo(result.value.event?.growthFactor ?? null, P.retention.maxGrowth, 'G'));
  });

  it('p = 1 very late ⇒ G = 1 + 2 × 1.5 = 4 (maximum growth)', () => {
    const result = updateRetention(assessed(), event(day(30), 2, responses(4, 4, 0.5)), P);
    assert.ok(closeTo(result.value.event?.spacingFactor ?? null, P.retention.maxSpacingFactor, 'B'));
    assert.ok(closeTo(result.value.event?.growthFactor ?? null, 4, 'G'));
  });

  it('p = 0 ⇒ G = G_MIN = 0.5', () => {
    const result = updateRetention(assessed(), event(day(3), 2, responses(0, 4, 0.5)), P);
    assert.ok(closeTo(result.value.event?.growthFactor ?? null, P.retention.minGrowth, 'G'));
  });

  it('early review (Δt < I_sched) ⇒ B < 1 reduces the gain, floored at B_MIN = 0.5 (RET_EARLY_REVIEW_REDUCED_GAIN)', () => {
    const result = updateRetention(assessed(), event(day(2), 4, responses(4, 4, 0.5)), P); // Δt = 1, I_sched = 4
    assert.ok(closeTo(result.value.event?.spacingFactor ?? null, P.retention.minSpacingFactor, 'B'));
    assert.ok(closeTo(result.value.event?.growthFactor ?? null, 1 + 2 * 1 * 0.5, 'G'));
    assert.deepEqual(codes(result), ['RET_STRENGTHENED', 'RET_EARLY_REVIEW_REDUCED_GAIN']);
  });
});

describe('D-01 §5 half-life clamping', () => {
  it('clamps at H_MAX = 365 (RET_HALF_LIFE_CAPPED)', () => {
    let state = assessed();
    let date = day(1);
    let interval = 1;
    for (let i = 0; i < 8; i += 1) {
      date = addDays(date, interval);
      state = updateRetention(state, event(date, interval, responses(4, 4, 0.5)), P).value.state;
      interval = Math.max(1, Math.round(state.halfLifeDays / 3));
    }
    date = addDays(date, interval);
    const result = updateRetention(state, event(date, interval, responses(4, 4, 0.5)), P);
    assert.equal(result.value.state.halfLifeDays, P.retention.maxHalfLifeDays);
    assert.ok(codes(result).includes('RET_HALF_LIFE_CAPPED'));
  });

  it('clamps at H_MIN = 1 (RET_HALF_LIFE_FLOORED)', () => {
    let state = initialRetentionState(LU, DAY0, P);
    let result = updateRetention(state, event(day(1), 1, responses(0, 4, 0)), P);
    for (let n = 2; n <= 4; n += 1) {
      state = result.value.state;
      result = updateRetention(state, event(day(n), 1, responses(0, 4, 0)), P);
    }
    assert.equal(result.value.state.halfLifeDays, P.retention.minHalfLifeDays);
    assert.ok(codes(result).includes('RET_HALF_LIFE_FLOORED'));
  });
});

describe('D-01 §5 same local day', () => {
  it('Day-0 post-log quiz updates D but never grows H', () => {
    const start = initialRetentionState(LU, DAY0, P);
    const result = updateRetention(start, event(DAY0, 1, responses(4, 4, 0.5), 'post_log'), P);
    assert.equal(result.value.event?.elapsedDays, 0);
    assert.equal(result.value.state.demonstratedRetention, 1);
    assert.equal(result.value.state.halfLifeDays, start.halfLifeDays);
    assert.deepEqual(codes(result), ['RET_FIRST_EVIDENCE', 'RET_SAME_DAY_NO_GROWTH']);
  });

  it('a same-day retry may shrink H', () => {
    const before = assessed();
    const result = updateRetention(before, event(day(1), 2, responses(0, 4, 0.5), 'retry'), P);
    assert.ok(result.value.state.halfLifeDays < before.halfLifeDays);
  });
});

describe('D-01 §5 exit, baseline and abandoned attempts', () => {
  it('an exited LU is frozen: automatic evidence changes nothing (EXIT-02, RET_FROZEN_EXITED)', () => {
    const frozen = freezeRetentionAtExit(assessed(), P);
    assert.deepEqual(codes(frozen), ['RET_FROZEN_EXITED']);
    assert.equal(frozen.value.frozen, true);
    const result = updateRetention(frozen.value, event(day(5), 4, responses(0, 4, 0.5)), P);
    assert.deepEqual(result.value.state, frozen.value);
    assert.equal(result.value.event, null);
    assert.deepEqual(codes(result), ['RET_FROZEN_EXITED']);
  });

  it('manual revision updates an exited LU and says so (EXIT-03, RET_MANUAL_REVISION_EVIDENCE)', () => {
    const frozen = freezeRetentionAtExit(assessed(), P).value;
    const result = updateRetention(frozen, event(day(5), 4, responses(0, 4, 0.5), 'manual_revision'), P);
    assert.ok(result.value.event);
    assert.ok((result.value.state.demonstratedRetention ?? 1) < (frozen.demonstratedRetention ?? 0));
    assert.equal(result.value.state.frozen, true);
    assert.deepEqual(codes(result), ['RET_MANUAL_REVISION_EVIDENCE', 'RET_WEAKENED']);
  });

  it('baseline evidence is never applied to LU retention (BASE-03)', () => {
    const start = initialRetentionState(LU, DAY0, P);
    const baseline = [response(true, { baseline: true }), response(false, { baseline: true })];
    const result = updateRetention(start, event(day(1), 1, baseline, 'baseline'), P);
    assert.deepEqual(result.value.state, start);
    assert.equal(result.value.event, null);
    assert.deepEqual(result.reasons, []);
  });

  it('answered responses of an abandoned attempt are ordinary evidence (CMP-05, EXT-04)', () => {
    // The evidence layer passes only answered responses; retention applies them normally.
    const viaAbandoned = updateRetention(assessed(), event(day(3), 2, responses(1, 2, 0.5), 'extension'), P);
    const viaSubmitted = updateRetention(assessed(), event(day(3), 2, responses(1, 2, 0.5), 'primary_recommended'), P);
    assert.deepEqual(viaAbandoned.value.state, viaSubmitted.value.state);
  });
});

describe('D-01 response weighting (§3 steps 1–2)', () => {
  it('splits a multi-LU question 1/m, and discounts wrong answers by κ·d', () => {
    const items = [
      response(true, { unitMultiplicity: 2 }), // w = 0.5
      response(false, { difficulty: 1, unitMultiplicity: 1 }), // w = 1 − 0.5·1 = 0.5
      response(false, { difficulty: null }), // default d = 0.5 → w = 0.75
    ];
    const result = updateRetention(initialRetentionState(LU, DAY0, P), event(day(1), 1, items), P);
    assert.ok(closeTo(result.value.event?.evidenceWeight ?? null, 1.75, 'W'));
    assert.ok(closeTo(result.value.event?.accuracy ?? null, 0.5 / 1.75, 'p'));
    assert.ok(closeTo(result.value.state.cumulativeCorrectWeight, 0.5, 'C_cum'));
  });
});

describe('D-01 §6 minimum data and displayed retention', () => {
  it('no evidence ⇒ displayed retention is undefined (null), never 0%', () => {
    assert.equal(demonstratedRetention(initialRetentionState(LU, DAY0, P)), null);
  });

  it('one response ⇒ D = p exactly', () => {
    const one = updateRetention(initialRetentionState(LU, DAY0, P), event(day(1), 1, [response(false)]), P);
    assert.equal(demonstratedRetention(one.value.state), 0);
  });

  it('displayed retention needs no date: time passing only moves internal recall', () => {
    const state = assessed();
    assert.equal(demonstratedRetention(state), 0.9);
    assert.ok(predictedRecall(state, day(400)) < predictedRecall(state, day(2)));
    assert.equal(demonstratedRetention(state), 0.9);
  });
});

describe('D-01 input validation and versioning', () => {
  it('rejects evidence dated before the last evidence', () => {
    assert.throws(() => updateRetention(assessed(), event(DAY0, 1, responses(1, 1, 0)), P), failsWith('INVALID_RETENTION_EVENT'));
    assert.throws(() => predictedRecall(assessed(), DAY0), failsWith('INVALID_RETENTION_EVENT'));
  });

  it('rejects a non-positive or non-integer scheduled interval, a bad multiplicity or difficulty', () => {
    for (const bad of [
      event(day(3), 0, responses(1, 1, 0)),
      event(day(3), 1.5, responses(1, 1, 0)),
      event(day(3), 2, [response(true, { unitMultiplicity: 0 })]),
      event(day(3), 2, [response(false, { difficulty: 1.5 })]),
    ]) {
      assert.throws(() => updateRetention(assessed(), bad, P), failsWith('INVALID_RETENTION_EVENT'));
    }
  });

  it('rejects evidence for another learning unit', () => {
    const other = { ...event(day(3), 2, responses(1, 1, 0)), evidence: { learningUnitId: learningUnitId('lu-2'), responses: responses(1, 1, 0) } };
    assert.throws(() => updateRetention(assessed(), other, P), failsWith('INVALID_RETENTION_EVENT'));
  });

  it('stamps state and results with the ParameterSet versions, and refuses to mix versions (Q-08: replay instead)', () => {
    const result = updateRetention(assessed(), event(day(3), 2, responses(1, 1, 0)), P);
    assert.equal(result.parameterVersion, 'params-v1');
    assert.equal(result.modelVersion, 'model-v1');
    assert.equal(result.value.state.parameterVersion, 'params-v1');
    assert.equal(result.value.state.modelVersion, 'model-v1');
    const v2: ParameterSet = { ...P, parameterVersion: 'params-v2' };
    assert.throws(() => updateRetention(assessed(), event(day(3), 2, responses(1, 1, 0)), v2), failsWith('PARAMETER_VERSION_MISMATCH'));
    assert.throws(() => freezeRetentionAtExit(assessed(), v2), failsWith('PARAMETER_VERSION_MISMATCH'));
  });

  it('returns immutable results', () => {
    const result = updateRetention(assessed(), event(day(3), 2, responses(1, 1, 0)), P);
    assert.ok(Object.isFrozen(result.value));
    assert.ok(Object.isFrozen(result.value.state));
    assert.ok(Object.isFrozen(result.value.event));
  });
});
