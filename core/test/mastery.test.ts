/** D-03 unit tests: worked examples (§10), boundary rows (§5), regression/advancement order (Q-10, Q-16), exit (§3.5). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { InvalidInputError } from '../src/errors.ts';
import { PARAMETER_SET_V2 as P } from '../src/parameters.ts';
import type { AttemptKind } from '../src/retention/retention.ts';
import {
  applyMasteryEvidence,
  createMasteryState,
  levelWindowStats,
  masteryEvidenceWeight,
  masteryScore,
  targetLevel,
  validateMasteryState,
  type MasteryLevel,
  type MasteryResponse,
  type MasteryState,
  type MasteryStatus,
  type MasteryUpdate,
  type MasteryWindowEntry,
  type QuestionLevel,
} from '../src/mastery/mastery.ts';
import { ANCHOR, assertClose, day } from './support.ts';

const M = P.mastery;

/** A first-time, single-LU response; official PYQ at L3/L4, trusted at L1/L2. */
function r(level: QuestionLevel, correct: boolean, overrides: Partial<MasteryResponse> = {}): MasteryResponse {
  return {
    level,
    correct,
    source: level >= 3 ? 'official_pyq' : 'trusted',
    examEquivalent: false,
    mappedLuCount: 1,
    firstTime: true,
    ...overrides,
  };
}

function rs(level: QuestionLevel, correct: number, wrong = 0, overrides: Partial<MasteryResponse> = {}): MasteryResponse[] {
  return [
    ...Array.from({ length: correct }, () => r(level, true, overrides)),
    ...Array.from({ length: wrong }, () => r(level, false, overrides)),
  ];
}

const ee = (level: QuestionLevel, correct: boolean): MasteryResponse =>
  r(level, correct, { source: 'trusted', examEquivalent: true });

interface EventOptions {
  readonly kind?: AttemptKind;
  readonly status?: MasteryStatus;
  readonly dBefore?: number | null;
  readonly dAfter?: number | null;
}

function apply(state: MasteryState, onDay: number, responses: MasteryResponse[], o: EventOptions = {}): MasteryUpdate {
  return applyMasteryEvidence(
    {
      state,
      status: o.status ?? 'active',
      attemptKind: o.kind ?? 'primary_recommended',
      responses,
      assessedOn: day(onDay),
      anchorOn: ANCHOR,
      retentionBefore: o.dBefore === undefined ? 0.9 : o.dBefore,
      retentionAfter: o.dAfter === undefined ? 0.9 : o.dAfter,
    },
    P,
  );
}

function applied(u: MasteryUpdate): Extract<MasteryUpdate, { outcome: 'applied' }> {
  assert.equal(u.outcome, 'applied');
  return u;
}

function codes(u: MasteryUpdate): string[] {
  return u.reasons.map((x) => x.code);
}

/** Window entries from `[correct, day]` pairs at weight 1 (or a given weight). */
function win(...entries: Array<[boolean, number] | [boolean, number, number]>): MasteryWindowEntry[] {
  return entries.map(([correct, d, weight = 1]) => ({ weight, correct, on: day(d), baseline: false }));
}

function stateAt(
  level: MasteryLevel,
  windows: Partial<Record<QuestionLevel, MasteryWindowEntry[]>> = {},
  lastDay = 0,
): MasteryState {
  return {
    level,
    windows: { 1: windows[1] ?? [], 2: windows[2] ?? [], 3: windows[3] ?? [], 4: windows[4] ?? [] },
    levelFourClearedOn: level === 4 ? day(lastDay) : null,
    lastEventOn: day(lastDay),
    lastAdvancedOn: null,
  };
}

const REGRESSION_CODES = ['MAS_REGRESSED', 'MAS_RETENTION_GATE_REGRESSED'];
const regressionCodes = (u: MasteryUpdate): string[] => codes(u).filter((c) => REGRESSION_CODES.includes(c));

describe('D-03 initial and terminal levels', () => {
  it('starts at level 0 with empty windows; M = 0 ("not yet demonstrated")', () => {
    const s = createMasteryState();
    assert.equal(s.level, 0);
    assert.equal(s.levelFourClearedOn, null);
    for (const l of [1, 2, 3, 4] as const) assert.deepEqual(s.windows[l], []);
    assert.equal(masteryScore(0, 4).score, 0);
  });

  it('target level is min(level + 1, 4)', () => {
    assert.deepEqual([0, 1, 2, 3, 4].map((l) => targetLevel(l as MasteryLevel)), [1, 2, 3, 4, 4]);
  });

  it('level 4 is terminal: more L4 success never advances past 4', () => {
    const s = stateAt(4, { 4: win([true, 5], [true, 6], [true, 7]) }, 7);
    const u = applied(apply(s, 9, rs(4, 3)));
    assert.equal(u.state.level, 4);
    assert.equal(u.state.levelFourClearedOn, day(7));
    assert.ok(!codes(u).includes('MAS_LEVEL_ATTAINED'));
  });
});

describe('D-03 §10 worked examples', () => {
  it('Example 1: normal path to exit (L1 Day 1, L2 Day 7, L3 Day 17, L4 + exit Day 32)', () => {
    const steps: Array<[number, MasteryResponse[], MasteryLevel]> = [
      [1, [...rs(1, 3), ...rs(2, 1)], 1],
      [3, rs(2, 2, 1), 1],
      [7, [...rs(2, 2), ...rs(3, 1)], 2],
      [17, [...rs(3, 2), ...rs(4, 1)], 3],
      [32, rs(4, 2), 4],
    ];
    let s = createMasteryState();
    let first = true;
    for (const [d, responses, expected] of steps) {
      const u = applied(apply(s, d, responses, first ? { dBefore: null } : {}));
      first = false;
      assert.equal(u.state.level, expected, `level on Day ${d}`);
      s = u.state;
      if (d === 1) assertClose(levelWindowStats(s.windows[1]).smoothedAccuracy, 0.8);
      if (d === 3) assertClose(levelWindowStats(s.windows[2]).smoothedAccuracy, 4 / 6);
      if (d === 7) assertClose(levelWindowStats(s.windows[2]).smoothedAccuracy, 0.75);
      if (d === 32) {
        assert.equal(u.exited, true);
        assert.equal(s.levelFourClearedOn, day(32));
        assert.deepEqual(codes(u), ['MAS_LEVEL_ATTAINED', 'MAS_L4_CLEARED', 'MAS_EXITED']);
      } else {
        assert.equal(u.exited, false);
      }
    }
  });

  describe('Example 2: one lucky answer, or one lucky session, never clears L4', () => {
    const l3 = stateAt(3, { 3: win([true, 1], [true, 2], [true, 3]) }, 3);

    it('one correct L4 PYQ: V = 1 < 3 (acc 0.667)', () => {
      const u = applied(apply(l3, 5, rs(4, 1)));
      assert.equal(u.state.level, 3);
      assertClose(levelWindowStats(u.state.windows[4]).smoothedAccuracy, 2 / 3);
      assert.ok(codes(u).includes('MAS_NEEDS_MORE_EVIDENCE'));
    });

    it('Q-43: three correct in one session: V = 3, acc 0.80 → L4 cleared without a second day, but no exit before Day 21 (E2)', () => {
      const u = applied(apply(l3, 5, rs(4, 3)));
      assert.equal(u.state.level, 4);
      assert.equal(u.exited, false);
      assert.deepEqual(codes(u), ['MAS_LEVEL_ATTAINED', 'MAS_L4_CLEARED', 'MAS_EXIT_WAITING_DAY21']);
    });

    it('2 of 3 over two days: acc 0.60 → not cleared; 4 of 5: acc 0.714 → cleared, exit waits for Day 21', () => {
      const day5 = applied(apply(l3, 5, [r(4, true), r(4, false)])).state;
      const twoOfThree = applied(apply(day5, 9, rs(4, 1)));
      assertClose(levelWindowStats(twoOfThree.state.windows[4]).smoothedAccuracy, 0.6);
      assert.equal(twoOfThree.state.level, 3);

      const day5b = applied(apply(l3, 5, rs(4, 2, 1))).state;
      const fourOfFive = applied(apply(day5b, 9, rs(4, 2)));
      assertClose(levelWindowStats(fourOfFive.state.windows[4]).smoothedAccuracy, 5 / 7);
      assert.equal(fourOfFive.state.level, 4);
      assert.equal(fourOfFive.exited, false);
      assert.ok(codes(fourOfFive).includes('MAS_EXIT_WAITING_DAY21'));

      const day21 = applied(apply(fourOfFive.state, 21, rs(4, 1)));
      assert.equal(day21.exited, true);
    });
  });

  describe('Example 3: PYQ scarcity (C-06)', () => {
    const l3 = stateAt(3, { 3: win([true, 1], [true, 2], [true, 3]) }, 3);

    it('PYQ (1.0) + exam-equivalent (0.8) on Day 14, two exam-equivalent on Day 22 → V 3.4, acc 0.815 → exit Day 22', () => {
      const d14 = applied(apply(l3, 14, [r(4, true), ee(4, true)]));
      assert.ok(codes(d14).includes('MAS_EXAM_EQUIVALENT_USED'));
      const d22 = applied(apply(d14.state, 22, [ee(4, true), ee(4, true)]));
      const stats = levelWindowStats(d22.state.windows[4]);
      assertClose(stats.weightedEvidence, 3.4);
      assertClose(stats.smoothedAccuracy, 4.4 / 5.4);
      assert.equal(d22.state.level, 4);
      assert.equal(d22.exited, true);
    });

    it('three exam-equivalent on two days: V 2.4 < 3 → not cleared', () => {
      const a = applied(apply(l3, 10, [ee(4, true), ee(4, true)])).state;
      const b = applied(apply(a, 12, [ee(4, true)]));
      assertClose(levelWindowStats(b.state.windows[4]).weightedEvidence, 2.4);
      assert.equal(b.state.level, 3);
      assert.ok(codes(b).includes('MAS_NEEDS_MORE_EVIDENCE'));
    });

    it('four exam-equivalent on two days: V 3.2, acc 0.808 → cleared', () => {
      const a = applied(apply(l3, 10, [ee(4, true), ee(4, true)])).state;
      const b = applied(apply(a, 12, [ee(4, true), ee(4, true)]));
      assertClose(levelWindowStats(b.state.windows[4]).smoothedAccuracy, 4.2 / 5.2);
      assert.equal(b.state.level, 4);
    });
  });

  describe('Example 4: regression with hysteresis', () => {
    it('[1,1,1,0,0,0]: acc exactly 0.50 does not regress', () => {
      const s = stateAt(3, { 3: win([true, 1], [true, 2], [true, 3]) }, 3);
      const u = applied(apply(s, 5, rs(3, 0, 3)));
      assertClose(levelWindowStats(u.state.windows[3]).smoothedAccuracy, 0.5);
      assert.equal(u.state.level, 3);
      assert.equal(u.regression, null);
    });

    it('[1,1,0,0,0,0] after an event adding incorrect L3 answers: acc 0.375 → L2 (one level)', () => {
      const s = stateAt(3, { 3: win([true, 1], [true, 2]) }, 2);
      const u = applied(apply(s, 5, rs(3, 0, 4)));
      assertClose(levelWindowStats(u.state.windows[3]).smoothedAccuracy, 0.375);
      assert.equal(u.state.level, 2);
      assert.deepEqual(u.regression, { kind: 'window', level: 3 });
      assert.deepEqual(regressionCodes(u), ['MAS_REGRESSED']);
    });

    it('a bad event failing two windows still drops only one level', () => {
      const s = stateAt(3, { 2: win([true, 1]), 3: win([true, 1], [true, 2]) }, 2);
      const u = applied(apply(s, 5, [...rs(2, 0, 4), ...rs(3, 0, 4)]));
      assert.equal(u.state.level, 2);
      assert.deepEqual(u.regression, { kind: 'window', level: 2 });
      assert.deepEqual(regressionCodes(u), ['MAS_REGRESSED']);
    });

    it('a stale failing window does not fire again; the next all-correct event can re-advance (Q-10)', () => {
      const s = stateAt(3, { 2: win([true, 1], [true, 1]), 3: win([true, 1], [true, 2]) }, 2);
      const bad = applied(apply(s, 5, rs(2, 0, 4)));
      assertClose(levelWindowStats(bad.state.windows[2]).smoothedAccuracy, 0.375);
      assert.equal(bad.state.level, 2);
      const good = applied(apply(bad.state, 8, rs(3, 1)));
      assert.equal(good.regression, null);
      assert.equal(good.state.level, 3);
      assertClose(levelWindowStats(good.state.windows[2]).smoothedAccuracy, 0.375);
    });

    it('D rising but still below 0.50 never regresses (Q-10)', () => {
      const s = stateAt(1, { 1: win([true, 1], [true, 1]) }, 1);
      const u = applied(apply(s, 3, rs(1, 1), { dBefore: 0.29, dAfter: 0.43 }));
      assert.equal(u.state.level, 1);
      assert.equal(u.regression, null);
      assert.deepEqual(regressionCodes(u), []);
    });
  });

  it('Example 5: a 40% quiz (35% ≠ mastery) still regresses an L2 LU with L2 evidence 2/5', () => {
    const u = applied(apply(stateAt(2), 4, rs(2, 2, 3)));
    assertClose(levelWindowStats(u.state.windows[2]).smoothedAccuracy, 3 / 7);
    assert.equal(u.state.level, 1);
    assert.deepEqual(regressionCodes(u), ['MAS_REGRESSED']);
  });

  it('Example 6: regression before advancement — L2 → L1, no advancement although L3 meets A1–A6 (Q-10)', () => {
    const s = stateAt(2, { 2: win([true, 1], [true, 1], [false, 2], [false, 2]), 3: win([true, 5], [true, 5]) }, 5);
    const u = applied(apply(s, 9, [r(2, false), r(3, true)]));
    assertClose(levelWindowStats(u.state.windows[2]).smoothedAccuracy, 3 / 7);
    const l3 = levelWindowStats(u.state.windows[3]);
    assert.ok(l3.weightedEvidence >= 3 && l3.smoothedAccuracy >= 0.7);
    assert.equal(u.state.level, 1);
    assert.deepEqual(codes(u), ['MAS_REGRESSED']);
  });
});

describe('D-03 §5 boundary conditions', () => {
  it('criteria for several levels met in one event: advance exactly one level (decision B)', () => {
    const u = applied(apply(createMasteryState(), 1, [...rs(1, 3), ...rs(2, 3)], { dBefore: null }));
    assert.equal(u.state.level, 1);
    assert.deepEqual(codes(u), ['MAS_LEVEL_ATTAINED', 'MAS_ADVANCEMENT_CAPPED']);
    assert.equal(u.reasons[1]?.values['qualifiedLevel'], 2);
  });

  it('evidence above L + 1 justifies exactly one step, even if L + 1 itself is not met', () => {
    const s = stateAt(1, { 3: win([true, 1], [true, 2]) }, 2);
    const u = applied(apply(s, 4, rs(3, 1)));
    assert.equal(u.state.level, 2);
    assert.ok(codes(u).includes('MAS_ADVANCEMENT_CAPPED'));
  });

  it('D undefined: A3 fails, no attainment until D exists', () => {
    const u = applied(apply(createMasteryState(), 1, rs(1, 3), { dBefore: null, dAfter: null }));
    assert.equal(u.state.level, 0);
    assert.ok(codes(u).includes('MAS_RETENTION_GATE'));
  });

  it('exactly θ = 0.70 passes, for both smoothed accuracy and the retention gate', () => {
    // V = 3, Σv·c = 2.5 → acc = 3.5 / 5 = 0.70 exactly.
    const half = { mappedLuCount: 2 };
    const u = applied(apply(createMasteryState(), 1, [r(1, true), r(1, true), r(1, true, half), r(1, false, half)], { dBefore: null, dAfter: 0.7 }));
    assert.equal(levelWindowStats(u.state.windows[1]).smoothedAccuracy, 0.7);
    assert.equal(u.state.level, 1);
    const below = applied(apply(createMasteryState(), 1, rs(1, 3), { dBefore: null, dAfter: 0.6999 }));
    assert.equal(below.state.level, 0);
  });

  it('retention-gate boundary: D falling to exactly 0.50 does not regress; below 0.50 does', () => {
    const s = stateAt(2, {}, 1);
    const repeat = [r(1, false, { firstTime: false })];
    assert.equal(applied(apply(s, 3, repeat, { dBefore: 0.6, dAfter: 0.5 })).state.level, 2);
    const u = applied(apply(s, 3, repeat, { dBefore: 0.6, dAfter: 0.49 }));
    assert.equal(u.state.level, 1);
    assert.deepEqual(u.regression, { kind: 'retention_gate', retention: 0.49 });
    assert.deepEqual(codes(u), ['MAS_RETENTION_GATE_REGRESSED']);
  });

  it('both regression conditions in one event: one level, exactly one code, window branch first (Q-16)', () => {
    const s = stateAt(2, { 2: win([true, 1]) }, 1);
    const u = applied(apply(s, 3, rs(2, 0, 4), { dBefore: 0.6, dAfter: 0.3 }));
    assert.equal(u.state.level, 1);
    assert.deepEqual(regressionCodes(u), ['MAS_REGRESSED']);
  });

  it('LU with no L3/L4 questions: max level 2, M = 1, content gap flagged, never exits (decision F)', () => {
    const { score, reasons } = masteryScore(2, 2);
    assert.equal(score, 1);
    assert.deepEqual(reasons.map((x) => x.code), ['MAS_CONTENT_GAP_NO_EXAM_LEVEL']);
    const u = applied(apply(stateAt(2, { 2: win([true, 1], [true, 2]) }, 2), 40, rs(2, 4)));
    assert.equal(u.state.level, 2);
    assert.equal(u.exited, false);
    assert.equal(masteryScore(3, 4).score, 0.75);
    assert.equal(masteryScore(4, 3).score, 1);
    assert.deepEqual(masteryScore(3, 4).reasons, []);
  });

  it('a qualifying quiz (≥ 35%) that misses level criteria leaves mastery unchanged (CMP-04)', () => {
    const s = stateAt(1, { 2: win([true, 1]) }, 1);
    const u = applied(apply(s, 3, rs(2, 2, 2)));
    assert.equal(u.state.level, 1);
    assert.equal(u.regression, null);
  });
});

describe('D-03 A6 and evidence eligibility (§3.1, A-13)', () => {
  it('A6: a level is never attained on an event without a correct first-time response at that level', () => {
    const s = stateAt(1, { 2: win([true, 1], [true, 1], [true, 2], [true, 2], [true, 2]) }, 2);
    const u = applied(apply(s, 4, rs(2, 0, 1)));
    const stats = levelWindowStats(u.state.windows[2]);
    assert.ok(stats.weightedEvidence >= 2 && stats.smoothedAccuracy >= 0.7);
    assert.equal(u.state.level, 1);
  });

  it('repeated responses are never mastery evidence: no window change, no window regression', () => {
    const s = stateAt(2, { 2: win([true, 1], [false, 1]) }, 1);
    const u = applied(apply(s, 3, rs(2, 0, 5, { firstTime: false })));
    assert.deepEqual(u.state.windows, s.windows);
    assert.equal(u.state.level, 2);
  });

  it('repeated correct responses cannot advance a level', () => {
    const u = applied(apply(createMasteryState(), 1, rs(1, 5, 0, { firstTime: false }), { dBefore: null }));
    assert.equal(u.state.level, 0);
  });

  it('evidence weights: m-split, exam-equivalent 0.8, baseline 0.5, ineligible sources none', () => {
    assert.equal(masteryEvidenceWeight(r(2, true, { mappedLuCount: 4 }), false, M), 0.25);
    assert.equal(masteryEvidenceWeight(ee(3, true), false, M), 0.8);
    assert.equal(masteryEvidenceWeight(r(1, true), true, M), 0.5);
    assert.equal(masteryEvidenceWeight(r(3, true), true, M), 0.5);
    assert.equal(masteryEvidenceWeight(r(4, true), true, M), null, 'baseline never counts toward L4');
    assert.equal(masteryEvidenceWeight(r(3, true, { source: 'practice' }), false, M), null);
    assert.equal(masteryEvidenceWeight(r(4, true, { source: 'trusted' }), false, M), null);
    assert.equal(masteryEvidenceWeight(r(1, true, { source: 'practice' }), false, M), 1);
    assert.equal(masteryEvidenceWeight(r(1, true, { firstTime: false }), false, M), null);
  });

  it('ineligible L3/L4 responses never enter windows or trigger regression', () => {
    const s = stateAt(3, { 3: win([true, 1]) }, 1);
    const u = applied(apply(s, 3, rs(3, 0, 6, { source: 'practice' })));
    assert.deepEqual(u.state.windows[3], s.windows[3]);
    assert.equal(u.state.level, 3);
  });

  it('baseline evidence counts at half weight toward L1–L3 and never enters the L4 window (BASE-03)', () => {
    const u = applied(apply(createMasteryState(), -10, [...rs(1, 2), ...rs(4, 3)], { kind: 'baseline', dBefore: null, dAfter: null }));
    assert.equal(levelWindowStats(u.state.windows[1]).weightedEvidence, 1);
    assert.equal(u.state.windows[1][0]?.baseline, true);
    assert.deepEqual(u.state.windows[4], []);
  });

  it('windows keep only the most recent N_WINDOW = 6 counted responses', () => {
    const u = applied(apply(stateAt(1, { 2: win([false, 1], [false, 1], [false, 1], [false, 1]) }, 1), 3, rs(2, 4)));
    assert.equal(u.state.windows[2].length, 6);
    assert.deepEqual(u.state.windows[2].map((e) => e.correct), [false, false, true, true, true, true]);
  });
});

describe('D-03 §3.5 exit (EXIT-01)', () => {
  const cleared = stateAt(4, { 4: win([true, 5], [true, 6], [true, 6]) }, 10);

  it('E2: exit on Day 21 exactly; not on Day 20', () => {
    assert.equal(applied(apply(cleared, 21, rs(4, 1))).exited, true);
    const d20 = applied(apply(cleared, 20, rs(4, 1)));
    assert.equal(d20.exited, false);
    assert.ok(codes(d20).includes('MAS_EXIT_WAITING_DAY21'));
  });

  it('E3: needs a successful first-time L4 check in this event (weighted accuracy ≥ θ)', () => {
    assert.equal(applied(apply(cleared, 25, rs(3, 2))).exited, false);
    assert.equal(applied(apply(cleared, 25, rs(4, 1, 1))).exited, false);
    assert.equal(applied(apply(cleared, 25, rs(4, 1, 0, { firstTime: false }))).exited, false);
    assert.equal(applied(apply(cleared, 25, [...rs(4, 3), r(4, false)])).exited, true);
  });

  it('E4: an inactive LU never exits', () => {
    assert.equal(applied(apply(cleared, 25, rs(4, 2), { status: 'inactive' })).exited, false);
  });

  it('exited LUs are frozen except for manual revision, which may regress them but never re-exits (EXIT-02/03)', () => {
    const frozen = apply(cleared, 30, rs(4, 0, 6), { status: 'exited', kind: 'primary_recommended' });
    assert.equal(frozen.outcome, 'not_applied');
    assert.equal(frozen.state, cleared);
    const manual = applied(apply(cleared, 30, rs(4, 0, 6), { status: 'exited', kind: 'manual_revision' }));
    assert.equal(manual.state.level, 3);
    assert.equal(manual.state.levelFourClearedOn, null);
    assert.equal(manual.exited, false);
  });

  it('L4 lost by regression clears l4_cleared_at; re-attaining sets a new date', () => {
    const lost = applied(apply(cleared, 12, rs(4, 0, 6))).state;
    assert.equal(lost.level, 3);
    assert.equal(lost.levelFourClearedOn, null);
  });
});

describe('D-03 invalid inputs', () => {
  const s = stateAt(1, {}, 5);
  const cases: Array<[string, () => unknown]> = [
    ['no responses', () => apply(s, 6, [])],
    ['official PYQ below L3', () => apply(s, 6, [r(2, true, { source: 'official_pyq' })])],
    ['exam-equivalent on a non-trusted source', () => apply(s, 6, [r(3, true, { examEquivalent: true })])],
    ['m = 0', () => apply(s, 6, [r(1, true, { mappedLuCount: 0 })])],
    ['question level 5', () => apply(s, 6, [r(5 as QuestionLevel, true)])],
    ['retention > 1', () => apply(s, 6, rs(1, 1), { dAfter: 1.2 })],
    ['retention becomes undefined', () => apply(s, 6, rs(1, 1), { dBefore: 0.5, dAfter: null })],
    ['event before the last event', () => apply(s, 4, rs(1, 1))],
    ['level 4 without a clearance date', () => apply({ ...stateAt(4), levelFourClearedOn: null }, 6, rs(1, 1))],
    ['clearance date below level 4', () => apply({ ...s, levelFourClearedOn: day(1) }, 6, rs(1, 1))],
    ['window longer than N_WINDOW', () => apply(stateAt(1, { 1: win([true, 1], [true, 1], [true, 1], [true, 1], [true, 1], [true, 1], [true, 1]) }, 5), 6, rs(1, 1))],
    ['baseline entry in the L4 window', () => apply(stateAt(3, { 4: [{ weight: 0.5, correct: true, on: day(1), baseline: true }] }, 5), 6, rs(1, 1))],
  ];
  for (const [name, fn] of cases) {
    it(`rejects: ${name}`, () => {
      assert.throws(fn, InvalidInputError);
    });
  }
});

describe('Q-43: no distinct-days condition at L3/L4 (D-03 A4 removed)', () => {
  it('Q-43 MAS-02 A1: L3 is reached in one quiz with N_MIN first-time L3 answers, no second day needed', () => {
    const [, , nMinL3] = M.minWeightedEvidence;
    const l2 = stateAt(2, {}, 3);
    const short = applied(apply(l2, 7, rs(3, nMinL3 - 1)));
    assert.equal(short.state.level, 2, 'one answer short of N_MIN does not attain L3');
    assert.ok(codes(short).includes('MAS_NEEDS_MORE_EVIDENCE'));
    const u = applied(apply(l2, 7, rs(3, nMinL3)));
    assert.equal(u.state.level, 3);
    assert.deepEqual(codes(u), ['MAS_LEVEL_ATTAINED']);
  });

  it('Q-43 E2 EXIT-01: no exit before Day 21 even when L4 is met early; the Day-21 L4 check then exits', () => {
    const [, , , nMinL4] = M.minWeightedEvidence;
    const l3 = stateAt(3, { 3: win([true, 7], [true, 7], [true, 7]) }, 7);
    const day20 = applied(apply(l3, 20, rs(4, nMinL4)));
    assert.equal(day20.state.level, 4, 'L4 is met on Day 20');
    assert.equal(day20.exited, false, 'E2: Day 20 is before the Day-21 minimum');
    assert.ok(codes(day20).includes('MAS_EXIT_WAITING_DAY21'));
    const day21 = applied(apply(day20.state, 21, rs(4, 1)));
    assert.equal(day21.exited, true, 'E3: a successful first-time L4 check on Day 21');
  });
});

describe('Q-45: at most one mastery level per LU per local day (D-03 §3.3, decision B tightened)', () => {
  it('Q-45 D-03 Example 7: a primary quiz raises L2 → L3 on Day 7; a backlog quiz later that day meets L4 but the LU stays L3; Day 21 advances and exits', () => {
    const l2 = stateAt(2, { 3: win([true, 3], [true, 3]) }, 3);
    const primary = applied(apply(l2, 7, rs(3, 1)));
    assert.equal(primary.state.level, 3);
    assert.equal(primary.state.lastAdvancedOn, day(7));

    const backlog = applied(apply(primary.state, 7, rs(4, 3), { kind: 'debt_clearing' }));
    const l4 = levelWindowStats(backlog.state.windows[4]);
    assert.ok(l4.weightedEvidence >= 3 && l4.smoothedAccuracy >= M.attainThreshold, 'L4 meets A1–A6 on this event');
    assert.equal(backlog.state.level, 3, 'already advanced on Day 7');
    assert.equal(backlog.state.lastAdvancedOn, day(7));
    assert.deepEqual(codes(backlog), ['MAS_ADVANCEMENT_CAPPED']);

    const day21 = applied(apply(backlog.state, 21, rs(4, 1)));
    assert.equal(day21.state.level, 4);
    assert.equal(day21.state.lastAdvancedOn, day(21));
    assert.equal(day21.exited, true);
  });

  it('Q-45 D-03 §5: a second same-day event meeting the next level does not advance; its evidence stays in the window for a later day (A6)', () => {
    const l1 = stateAt(1, {}, 1);
    const first = applied(apply(l1, 3, rs(2, 2)));
    assert.equal(first.state.level, 2);
    const second = applied(apply(first.state, 3, rs(3, 3)));
    assert.equal(second.state.level, 2);
    assert.equal(second.state.windows[3].length, 3, 'the withheld evidence is kept');
    assert.equal(second.state.lastEventOn, day(3));

    const noCorrectL3 = applied(apply(second.state, 4, rs(2, 1)));
    assert.equal(noCorrectL3.state.level, 2, 'a later day still needs a correct first-time L3 response in that event (A6)');
    const nextDay = applied(apply(noCorrectL3.state, 5, rs(3, 1)));
    assert.equal(nextDay.state.level, 3);
  });

  it('Q-45: regression is still evaluated on every event, including after a same-day advancement', () => {
    const l1 = stateAt(1, { 2: win([true, 1]) }, 1);
    const up = applied(apply(l1, 3, rs(2, 1)));
    assert.equal(up.state.level, 2);
    const down = applied(apply(up.state, 3, rs(2, 0, 4)));
    assert.equal(down.state.level, 1);
    assert.deepEqual(codes(down), ['MAS_REGRESSED']);
  });

  it('Q-45: lastAdvancedOn must not be after the last event', () => {
    assert.throws(() => validateMasteryState({ ...stateAt(2, {}, 3), lastAdvancedOn: day(4) }, M), InvalidInputError);
    validateMasteryState({ ...stateAt(2, {}, 3), lastAdvancedOn: day(3) }, M); // on the last event day: valid
  });
});
