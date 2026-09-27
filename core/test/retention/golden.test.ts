// D-01 §10 worked examples as golden tests. Exact closed-form expectations are
// checked to 1e-9, and the 3-decimal values printed in the decision record are
// checked by rounding.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PARAMETERS_V1,
  addDays,
  initialHalfLifeDays,
  initialRetentionState,
  localDate,
  predictedRecall,
  updateRetention,
} from '../../src/index.js';
import type { RetentionState } from '../../src/index.js';
import { LU, closeTo, event, responses, round3 } from '../support/retention.js';

const P = PARAMETERS_V1;
const DAY0 = localDate(2026, 10, 1);
const day = (n: number) => addDays(DAY0, n);
const H0 = 1 / Math.log2(1 / P.retention.targetRecall);
const codes = (result: { reasons: readonly { code: string }[] }) => result.reasons.map((r) => r.code);

describe('D-01 initial state (Day-0 log)', () => {
  it('H0 = 1 / log2(1/R_TARGET) ≈ 3.106 days, derived so that R(Day 1) = R_TARGET', () => {
    assert.ok(closeTo(initialHalfLifeDays(P), H0, 'H0'));
    assert.equal(round3(initialHalfLifeDays(P)), 3.106);
    const s = initialRetentionState(LU, DAY0, P);
    assert.ok(closeTo(predictedRecall(s, day(1)), P.retention.targetRecall, 'R(Day 1)'));
  });

  it('D is undefined ("not yet assessed"), W_cum = C_cum = 0, t_last = log date', () => {
    const s = initialRetentionState(LU, DAY0, P);
    assert.equal(s.demonstratedRetention, null);
    assert.equal(s.cumulativeEvidenceWeight, 0);
    assert.equal(s.cumulativeCorrectWeight, 0);
    assert.deepEqual(s.lastEvidenceDate, DAY0);
    assert.equal(s.frozen, false);
  });
});

describe('D-01 Example 1: nominal student reproduces the ladder (10 responses, 9 correct, wrong d = 0)', () => {
  const rows = [
    { day: 1, dt: 1, scheduled: 1, h: 2 * H0, printedH: 6.213 },
    { day: 3, dt: 2, scheduled: 2, h: 4 * H0, printedH: 12.425 },
    { day: 7, dt: 4, scheduled: 4, h: 8 * H0, printedH: 24.85 },
  ];

  it('matches every row: Δt, R_pred = 0.800, p = 0.90, D′ = 0.900, G = 2.0, H′', () => {
    let state: RetentionState = initialRetentionState(LU, DAY0, P);
    for (const row of rows) {
      const result = updateRetention(state, event(day(row.day), row.scheduled, responses(9, 10, 0)), P);
      const e = result.value.event;
      assert.ok(e, `Day ${row.day} applied`);
      assert.equal(e.elapsedDays, row.dt);
      assert.ok(closeTo(e.predictedRecallBefore, 0.8, `R_pred Day ${row.day}`));
      assert.ok(closeTo(e.evidenceWeight, 10, 'W'));
      assert.ok(closeTo(e.accuracy, 0.9, 'p'));
      assert.ok(closeTo(e.spacingFactor, 1, 'B'));
      assert.ok(closeTo(e.growthFactor, 2, 'G'));
      assert.ok(closeTo(result.value.state.demonstratedRetention, 0.9, 'D′'));
      assert.ok(closeTo(result.value.state.halfLifeDays, row.h, 'H′'));
      assert.equal(round3(result.value.state.halfLifeDays), row.printedH);
      state = result.value.state;
    }
    assert.ok(closeTo(state.cumulativeEvidenceWeight, 30, 'W_cum'));
    assert.ok(closeTo(state.cumulativeCorrectWeight, 27, 'C_cum'));
  });

  it('explains the first review as first evidence plus strengthening', () => {
    const result = updateRetention(initialRetentionState(LU, DAY0, P), event(day(1), 1, responses(9, 10, 0)), P);
    assert.deepEqual(codes(result), ['RET_FIRST_EVIDENCE', 'RET_STRENGTHENED']);
    assert.equal(result.reasons[0]?.explanation, 'First evidence for this learning unit: 90% recalled.');
    assert.equal(result.reasons[1]?.explanation, 'Strong recall (90%): memory now lasts longer (half-life 3.1 → 6.2 days).');
  });
});

/** State after Day 1 of Example 1: H = 2·H0, D = 0.90, W_cum = 10, t_last = Day 1. */
function afterExample1Day1(): RetentionState {
  return updateRetention(initialRetentionState(LU, DAY0, P), event(day(1), 1, responses(9, 10, 0)), P).value.state;
}

describe('D-01 Example 2: late review (due Day 3, taken Day 6: Δt = 5, I_sched = 2)', () => {
  it('4/4 correct: R_pred = 0.572, p = 1.0, B = 1.5, G = 4.0, H′ = 24.85, D′ = 0.967', () => {
    const result = updateRetention(afterExample1Day1(), event(day(6), 2, responses(4, 4, 0.5)), P);
    const e = result.value.event;
    assert.ok(e);
    assert.equal(e.elapsedDays, 5);
    assert.ok(closeTo(e.predictedRecallBefore, 0.8 ** 2.5, 'R_pred'));
    assert.equal(round3(e.predictedRecallBefore), 0.572);
    assert.ok(closeTo(e.accuracy, 1, 'p'));
    assert.ok(closeTo(e.spacingFactor, 1.5, 'B'));
    assert.ok(closeTo(e.growthFactor, 4, 'G'));
    assert.ok(closeTo(result.value.state.halfLifeDays, 8 * H0, 'H′'));
    assert.equal(round3(result.value.state.halfLifeDays), 24.85);
    assert.ok(closeTo(result.value.state.demonstratedRetention, 5.8 / 6, 'D′'));
    assert.equal(round3(result.value.state.demonstratedRetention), 0.967);
    assert.deepEqual(codes(result), ['RET_STRENGTHENED', 'RET_STRENGTHENED_AFTER_DELAY']);
  });

  it('1/4 correct (wrong d = 0.5): W = 3.25, p = 0.308, G = 0.5, H′ = 3.106, D′ = 0.533', () => {
    const result = updateRetention(afterExample1Day1(), event(day(6), 2, responses(1, 4, 0.5)), P);
    const e = result.value.event;
    assert.ok(e);
    assert.ok(closeTo(e.evidenceWeight, 3.25, 'W'));
    assert.ok(closeTo(e.accuracy, 1 / 3.25, 'p'));
    assert.equal(round3(e.accuracy), 0.308);
    assert.equal(e.spacingFactor, null);
    assert.ok(closeTo(e.growthFactor, 0.5, 'G'));
    assert.ok(closeTo(result.value.state.halfLifeDays, H0, 'H′'));
    assert.ok(closeTo(result.value.state.demonstratedRetention, 2.8 / 5.25, 'D′'));
    assert.equal(round3(result.value.state.demonstratedRetention), 0.533);
    assert.deepEqual(codes(result), ['RET_WEAKENED']);
  });
});

describe('D-01 Example 3: weak start, then recovery (4 questions, wrong d = 0.5)', () => {
  it('matches every row: W, p, D′, G, H′', () => {
    const rows = [
      { day: 1, correct: 1, w: 3.25, p: 0.308, d: 0.308, g: 0.5, h: 1.553 },
      { day: 2, correct: 2, w: 3.5, p: 0.571, d: 0.476, g: 0.714, h: 1.109 },
      { day: 3, correct: 4, w: 4, p: 1, d: 0.825, g: 3, h: 3.328 },
    ];
    let state = initialRetentionState(LU, DAY0, P);
    for (const row of rows) {
      // D-02 schedules this student one day at a time, so I_sched = 1 at every review.
      const result = updateRetention(state, event(day(row.day), 1, responses(row.correct, 4, 0.5)), P);
      const e = result.value.event;
      assert.ok(e);
      assert.ok(closeTo(e.evidenceWeight, row.w, `W Day ${row.day}`));
      assert.equal(round3(e.accuracy), row.p);
      assert.equal(round3(result.value.state.demonstratedRetention), row.d);
      assert.equal(round3(e.growthFactor), row.g);
      assert.equal(round3(result.value.state.halfLifeDays), row.h);
      state = result.value.state;
    }
    // Exact closed forms for the final state.
    const d1 = 1 / 3.25;
    const d2 = (2 * d1 + 3.5 * (2 / 3.5)) / 5.5;
    assert.ok(closeTo(state.demonstratedRetention, (2 * d2 + 4) / 6, 'D′ Day 3'));
    assert.ok(closeTo(state.halfLifeDays, (H0 / 2) * (2 / 3.5 / 0.8) * 3, 'H′ Day 3'));
  });
});

describe('D-01 Example 4: same-day extension (no growth, shrink allowed)', () => {
  function afterExample1Day3(): RetentionState {
    return updateRetention(afterExample1Day1(), event(day(3), 2, responses(9, 10, 0)), P).value.state;
  }

  it('1 of 2 correct (wrong d = 0.5): W = 1.75, p = 0.571, D′ = 0.747, G = 0.714, H′ = 8.875', () => {
    const result = updateRetention(afterExample1Day3(), event(day(3), 4, responses(1, 2, 0.5), 'extension'), P);
    const e = result.value.event;
    assert.ok(e);
    assert.equal(e.elapsedDays, 0);
    assert.ok(closeTo(e.evidenceWeight, 1.75, 'W'));
    assert.ok(closeTo(e.accuracy, 1 / 1.75, 'p'));
    assert.ok(closeTo(result.value.state.demonstratedRetention, 2.8 / 3.75, 'D′'));
    assert.equal(round3(result.value.state.demonstratedRetention), 0.747);
    assert.ok(closeTo(e.growthFactor, 1 / 1.75 / 0.8, 'G'));
    assert.ok(closeTo(result.value.state.halfLifeDays, 4 * H0 * (1 / 1.75 / 0.8), 'H′'));
    assert.equal(round3(result.value.state.halfLifeDays), 8.875);
    assert.deepEqual(codes(result), ['RET_WEAKENED']);
  });

  it('both correct: D′ = 0.950 and H′ stays 12.425 (RET_SAME_DAY_NO_GROWTH)', () => {
    const result = updateRetention(afterExample1Day3(), event(day(3), 4, responses(2, 2, 0.5), 'extension'), P);
    assert.ok(closeTo(result.value.state.demonstratedRetention, 0.95, 'D′'));
    assert.ok(closeTo(result.value.state.halfLifeDays, 4 * H0, 'H′'));
    assert.equal(round3(result.value.state.halfLifeDays), 12.425);
    assert.equal(result.value.event?.spacingFactor, null);
    assert.ok(closeTo(result.value.event?.growthFactor ?? null, 1, 'G'));
    assert.deepEqual(codes(result), ['RET_SAME_DAY_NO_GROWTH']);
  });
});
