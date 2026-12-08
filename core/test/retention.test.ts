/** D-01 unit tests: worked examples (§10), boundary conditions (§5) and invalid inputs. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { InvalidInputError } from '../src/errors.ts';
import { PARAMETER_SET_V2 as P } from '../src/parameters.ts';
import {
  applyRetentionEvidence,
  createRetentionState,
  initialHalfLifeDays,
  predictedRecall,
  responseWeight,
  type AttemptKind,
  type RetentionEvidenceInput,
  type RetentionResponse,
  type RetentionState,
  type RetentionStatus,
  type RetentionUpdate,
} from '../src/retention/retention.ts';
import { ANCHOR, assertClose, day, response, responses } from './support.ts';

const H0 = initialHalfLifeDays(P.retention);

function apply(
  state: RetentionState,
  assessedOn: number,
  rs: RetentionResponse[],
  scheduledIntervalDays: number | null,
  attemptKind: AttemptKind = 'primary_recommended',
  status: RetentionStatus = 'active',
): RetentionUpdate {
  const input: RetentionEvidenceInput = { state, status, attemptKind, responses: rs, assessedOn: day(assessedOn), scheduledIntervalDays };
  return applyRetentionEvidence(input, P);
}

function applied(update: RetentionUpdate): Extract<RetentionUpdate, { outcome: 'applied' }> {
  assert.equal(update.outcome, 'applied');
  return update;
}

function codes(update: RetentionUpdate): string[] {
  return update.reasons.map((r) => r.code);
}

function stateAt(halfLifeDays: number, demonstratedRetention: number, onDay: number): RetentionState {
  return { halfLifeDays, demonstratedRetention, cumulativeWeight: 10, cumulativeCorrectWeight: 9, lastEvidenceOn: day(onDay) };
}

describe('D-01 initial state', () => {
  it('derives H0 = 1/log2(1/R_TARGET) ≈ 3.106 days and leaves D undefined', () => {
    const s = createRetentionState(ANCHOR, P);
    assertClose(s.halfLifeDays, 3.10628371950539, 1e-12);
    assert.equal(s.demonstratedRetention, null);
    assert.equal(s.cumulativeWeight, 0);
    assert.equal(s.cumulativeCorrectWeight, 0);
    assert.equal(s.lastEvidenceOn, ANCHOR);
  });

  it('H0 puts predicted recall at exactly R_TARGET on Day 1', () => {
    assertClose(predictedRecall(createRetentionState(ANCHOR, P), day(1), P), 0.8, 1e-12);
    assert.equal(predictedRecall(createRetentionState(ANCHOR, P), day(0), P), 1);
  });
});

describe('D-01 §10 worked examples', () => {
  it('Example 1: nominal student reproduces the ladder half-lives', () => {
    let s = createRetentionState(ANCHOR, P);
    const rows: Array<[number, number, number]> = [
      [1, 1, 6.213],
      [3, 2, 12.425],
      [7, 4, 24.85],
    ];
    let expectedH = H0;
    for (const [d, iSched, h] of rows) {
      assertClose(predictedRecall(s, day(d), P), 0.8, 1e-9, `R_pred day ${d}`);
      const u = applied(apply(s, d, responses(9, 1, 0), iSched));
      expectedH *= 2;
      assertClose(u.evidence.accuracy, 0.9);
      assertClose(u.state.demonstratedRetention ?? -1, 0.9);
      assertClose(u.evidence.growthFactor, 2);
      assertClose(u.state.halfLifeDays, expectedH);
      assertClose(u.state.halfLifeDays, h, 1e-3);
      s = u.state;
    }
  });

  it('Example 2: late but successful (Day 6, I_sched = 2)', () => {
    const afterDay1 = applied(apply(createRetentionState(ANCHOR, P), 1, responses(9, 1, 0), 1)).state;
    assertClose(predictedRecall(afterDay1, day(6), P), 0.572, 1e-3);
    const u = applied(apply(afterDay1, 6, responses(4, 0), 2));
    assertClose(u.evidence.spacingFactor ?? -1, 1.5);
    assertClose(u.evidence.growthFactor, 4);
    assertClose(u.state.halfLifeDays, 24.85, 1e-3);
    assertClose(u.state.demonstratedRetention ?? -1, (2 * 0.9 + 4) / 6);
    assert.deepEqual(codes(u), ['RET_STRENGTHENED', 'RET_STRENGTHENED_AFTER_DELAY']);

    const weak = applied(apply(afterDay1, 6, responses(1, 3, 0.5), 2));
    assertClose(weak.evidence.weight, 3.25);
    assertClose(weak.evidence.accuracy, 1 / 3.25);
    assertClose(weak.evidence.growthFactor, 0.5);
    assertClose(weak.state.halfLifeDays, H0);
    assertClose(weak.state.demonstratedRetention ?? -1, (1.8 + 1) / 5.25);
    assert.deepEqual(codes(weak), ['RET_WEAKENED']);
  });

  it('Example 3: weak start, then recovery', () => {
    const rows: Array<[number, number, number, number, number, number, number]> = [
      // day, correct, I_sched, W, p, D', H'
      [1, 1, 1, 3.25, 0.308, 0.308, 1.553],
      [2, 2, 1, 3.5, 0.571, 0.476, 1.109],
      [3, 4, 1, 4, 1, 0.825, 3.328],
    ];
    let s = createRetentionState(ANCHOR, P);
    for (const [d, correct, iSched, w, p, dPrime, h] of rows) {
      const u = applied(apply(s, d, responses(correct, 4 - correct, 0.5), iSched));
      assertClose(u.evidence.weight, w, 1e-9, `W day ${d}`);
      assertClose(u.evidence.accuracy, p, 1e-3, `p day ${d}`);
      assertClose(u.state.demonstratedRetention ?? -1, dPrime, 1e-3, `D day ${d}`);
      assertClose(u.state.halfLifeDays, h, 1e-3, `H day ${d}`);
      s = u.state;
    }
  });

  it('Example 4: same-day extension can shrink H but never grow it', () => {
    const day3 = stateAt(12.425, 0.9, 3);
    const mixed = applied(apply(day3, 3, [response(true), response(false, 0.5)], 2, 'extension'));
    assertClose(mixed.evidence.weight, 1.75);
    assertClose(mixed.state.demonstratedRetention ?? -1, 2.8 / 3.75);
    assertClose(mixed.state.halfLifeDays, 12.425 * (1 / 1.75 / 0.8), 1e-9);
    assertClose(mixed.state.halfLifeDays, 8.875, 1e-3);

    const perfect = applied(apply(day3, 3, responses(2, 0), 2, 'extension'));
    assertClose(perfect.state.demonstratedRetention ?? -1, 0.95);
    assert.equal(perfect.state.halfLifeDays, 12.425);
    assert.equal(perfect.evidence.spacingFactor, null);
    assert.deepEqual(codes(perfect), ['RET_SAME_DAY_NO_GROWTH']);
  });
});

describe('D-01 §5 boundary conditions', () => {
  const s = stateAt(10, 0.6, 0);

  it('p = R_TARGET holds H (G = 1, RET_HELD)', () => {
    const u = applied(apply(s, 5, responses(4, 1, 0), 5));
    assert.equal(u.evidence.accuracy, 0.8);
    assert.equal(u.evidence.growthFactor, 1);
    assert.equal(u.state.halfLifeDays, 10);
    assert.deepEqual(codes(u), ['RET_HELD']);
  });

  it('p = 1 on time gives G = G_MAX = 3; very late gives G = 4', () => {
    assertClose(applied(apply(s, 5, responses(3, 0), 5)).evidence.growthFactor, 3);
    assertClose(applied(apply(s, 50, responses(3, 0), 5)).evidence.growthFactor, 4);
  });

  it('p = 0 gives G = G_MIN = 0.5', () => {
    assert.equal(applied(apply(s, 5, responses(0, 3), 5)).evidence.growthFactor, 0.5);
  });

  it('an early review reduces the gain, down to B_MIN', () => {
    const u = applied(apply(s, 1, responses(3, 0), 4));
    assert.equal(u.evidence.spacingFactor, 0.5);
    assertClose(u.evidence.growthFactor, 2);
    assert.ok(codes(u).includes('RET_EARLY_REVIEW_REDUCED_GAIN'));
  });

  it('clamps H to [H_MIN, H_MAX] with reason codes', () => {
    const capped = applied(apply(stateAt(300, 0.9, 0), 30, responses(3, 0), 30));
    assert.equal(capped.state.halfLifeDays, 365);
    assert.ok(codes(capped).includes('RET_HALF_LIFE_CAPPED'));
    const floored = applied(apply(stateAt(1.5, 0.5, 0), 2, responses(0, 3), 2));
    assert.equal(floored.state.halfLifeDays, 1);
    assert.ok(codes(floored).includes('RET_HALF_LIFE_FLOORED'));
  });

  it('first evidence sets D = p and reports RET_FIRST_EVIDENCE', () => {
    const u = applied(apply(createRetentionState(ANCHOR, P), 1, responses(1, 1, 0), 1));
    assert.equal(u.state.demonstratedRetention, 0.5);
    assert.equal(codes(u)[0], 'RET_FIRST_EVIDENCE');
  });

  it('Day-0 post-log quiz updates D but cannot grow H', () => {
    const u = applied(apply(createRetentionState(ANCHOR, P), 0, responses(3, 0), 1, 'post_log'));
    assert.equal(u.state.demonstratedRetention, 1);
    assert.equal(u.state.halfLifeDays, H0);
  });

  it('baseline evidence is not applied to LU retention (BASE-03)', () => {
    const u = apply(s, 5, responses(3, 0), 5, 'baseline');
    assert.equal(u.outcome, 'not_applied');
    assert.equal(u.outcome === 'not_applied' ? u.cause : '', 'baseline_not_applied');
    assert.equal(u.state, s);
  });

  it('an exited LU is frozen except for manual revision (EXIT-02/03)', () => {
    const frozen = apply(s, 5, responses(0, 3), null, 'debt_clearing', 'exited');
    assert.equal(frozen.outcome, 'not_applied');
    assert.equal(frozen.state, s);
    assert.deepEqual(codes(frozen), ['RET_FROZEN_EXITED']);

    const manual = applied(apply(s, 5, responses(0, 3), null, 'manual_revision', 'exited'));
    assert.equal(manual.state.halfLifeDays, 5);
    assert.ok(codes(manual).includes('RET_MANUAL_REVISION_EVIDENCE'));
  });

  it('missing difficulty counts as 0.5; multi-LU questions split weight by m', () => {
    assert.equal(responseWeight(response(false, null), P.retention), 0.75);
    assert.equal(responseWeight(response(false, 1), P.retention), 0.5);
    assert.equal(responseWeight(response(true, 1, 2), P.retention), 0.5);
    assert.equal(responseWeight(response(false, 0, 4), P.retention), 0.25);
  });

  it('accumulates W_cum and C_cum', () => {
    const u = applied(apply(createRetentionState(ANCHOR, P), 1, [response(true), response(false, 0.5), response(true, 0, 2)], 1));
    assert.equal(u.state.cumulativeWeight, 1 + 0.75 + 0.5);
    assert.equal(u.state.cumulativeCorrectWeight, 1.5);
  });
});

describe('D-01 manual revision of an exited LU (audit Q-20)', () => {
  // Example 5: the nominal LU of Example 1 exits after Day 21 (H = 32·H0 ≈ 99.401, D = 0.90).
  const exitedState: RetentionState = { ...stateAt(32 * H0, 0.9, 21) };

  it('Example 5: success on a later day uses neutral B = 1.0 → G = 3, H′ ≈ 298.2, D′ ≈ 0.967', () => {
    const u = applied(apply(exitedState, 51, responses(4, 0), null, 'manual_revision', 'exited'));
    assert.equal(u.evidence.spacingFactor, 1);
    assertClose(u.evidence.growthFactor, 3);
    assertClose(u.state.halfLifeDays, 96 * H0);
    assertClose(u.state.halfLifeDays, 298.2, 1e-1);
    assertClose(u.state.demonstratedRetention ?? -1, (2 * 0.9 + 4) / 6);
    assert.deepEqual(codes(u), ['RET_MANUAL_REVISION_EVIDENCE', 'RET_STRENGTHENED']);
  });

  it('Example 5: a failed manual revision shrinks H as usual (no spacing factor)', () => {
    const u = applied(apply(exitedState, 51, responses(1, 3, 0.5), null, 'manual_revision', 'exited'));
    assert.equal(u.evidence.spacingFactor, null);
    assert.equal(u.evidence.growthFactor, 0.5);
    assertClose(u.state.halfLifeDays, 49.7, 1e-2);
  });

  it('same-day success on an exited LU keeps G = 1 (no growth)', () => {
    const u = applied(apply(exitedState, 21, responses(4, 0), null, 'manual_revision', 'exited'));
    assert.equal(u.evidence.spacingFactor, null);
    assert.equal(u.evidence.growthFactor, 1);
    assert.equal(u.state.halfLifeDays, exitedState.halfLifeDays);
  });

  it('neutral B equals on-time spacing: same result as an active LU reviewed exactly on schedule', () => {
    const exited = applied(apply(exitedState, 51, responses(9, 1, 0), null, 'manual_revision', 'exited'));
    const onTime = applied(apply(exitedState, 51, responses(9, 1, 0), 30, 'manual_revision', 'active'));
    assert.equal(exited.state.halfLifeDays, onTime.state.halfLifeDays);
  });

  it('an exited LU must not be given a scheduled interval; an active LU must have one', () => {
    assert.throws(() => apply(exitedState, 51, responses(4, 0), 30, 'manual_revision', 'exited'), InvalidInputError);
    assert.throws(() => apply(exitedState, 51, responses(4, 0), null, 'manual_revision', 'active'), InvalidInputError);
  });
});

describe('D-01 predicted-recall numerical floor (audit Q-22)', () => {
  const fastForgetting: RetentionState = { ...stateAt(1, 0.5, 0) };

  it('ordinary values are unchanged: R = 2^(−Δt/H) exactly', () => {
    assert.equal(predictedRecall(fastForgetting, day(10), P), 2 ** -10);
    assert.equal(predictedRecall(fastForgetting, day(1074), P), 2 ** -1074);
    assert.equal(predictedRecall(fastForgetting, day(0), P), 1);
  });

  it('values that underflow to 0 report the smallest positive double', () => {
    assert.equal(2 ** -1100, 0);
    assert.equal(predictedRecall(fastForgetting, day(1100), P), Number.MIN_VALUE);
    assert.equal(predictedRecall(fastForgetting, day(2_000_000), P), Number.MIN_VALUE);
  });

  it('stays in (0, 1] and non-increasing across the underflow boundary', () => {
    let previous = 1;
    for (const d of [0, 1, 100, 1000, 1073, 1074, 1075, 1076, 1100, 10_000, 2_900_000]) {
      const r = predictedRecall(fastForgetting, day(d), P);
      assert.ok(r > 0 && r <= 1, `R(${d}) = ${r}`);
      assert.ok(r <= previous, `R not non-increasing at ${d}`);
      previous = r;
    }
  });
});

describe('D-01 invalid inputs', () => {
  const s = stateAt(10, 0.6, 5);
  const cases: Array<[string, () => unknown]> = [
    ['no responses', () => apply(s, 6, [], 1)],
    ['m = 0', () => apply(s, 6, [response(true, 0, 0)], 1)],
    ['m not an integer', () => apply(s, 6, [response(true, 0, 1.5)], 1)],
    ['difficulty > 1', () => apply(s, 6, [response(true, 1.2)], 1)],
    ['difficulty NaN', () => apply(s, 6, [response(true, Number.NaN)], 1)],
    ['assessed before t_last', () => apply(s, 4, responses(1, 0), 1)],
    ['I_sched = 0', () => apply(s, 6, responses(1, 0), 0)],
    ['I_sched not an integer', () => apply(s, 6, responses(1, 0), 1.5)],
    ['I_sched missing for an active LU', () => apply(s, 6, responses(1, 0), null)],
    ['I_sched given for an exited LU', () => apply(s, 6, responses(1, 0), 3, 'manual_revision', 'exited')],
    ['H below H_MIN', () => apply({ ...s, halfLifeDays: 0.5 }, 6, responses(1, 0), 1)],
    ['H above H_MAX', () => apply({ ...s, halfLifeDays: 400 }, 6, responses(1, 0), 1)],
    ['D undefined with evidence', () => apply({ ...s, demonstratedRetention: null }, 6, responses(1, 0), 1)],
    ['D set without evidence', () => apply({ ...s, cumulativeWeight: 0, cumulativeCorrectWeight: 0 }, 6, responses(1, 0), 1)],
    ['D > 1', () => apply({ ...s, demonstratedRetention: 1.1 }, 6, responses(1, 0), 1)],
    ['C_cum > W_cum', () => apply({ ...s, cumulativeCorrectWeight: 11 }, 6, responses(1, 0), 1)],
    ['R before t_last', () => predictedRecall(s, day(4), P)],
  ];
  for (const [name, fn] of cases) {
    it(`rejects: ${name}`, () => {
      assert.throws(fn, InvalidInputError);
    });
  }
});
